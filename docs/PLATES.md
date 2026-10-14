# Reading number plates

"Read plates" in the viewer lists the number plates seen in one clip: the text, a picture of each plate, the car's colour, and the moment it was clearest (tap to jump there). It's meant for incidents, so you can note who was involved.

## Privacy

Plates are personal data about other people, so the feature is deliberately narrow:

- **On the phone only.** The models ship inside the app, the clip is read from the phone's own copy, and nothing is sent anywhere. It works with no internet.
- **One clip at a time, on request.** There's no scanning of all footage and no searchable list of every plate you've passed.
- **Kept with the clip.** Results are stored on the phone against that clip only, and are deleted with it, or straight away with "Remove plates".
- **Tax & MOT, only when you ask.** For a British plate, "Tax & MOT" copies it and opens DVLA's official checker ([vehicleenquiry.service.gov.uk](https://vehicleenquiry.service.gov.uk/)) in your browser, to paste in. The checker also shows the car's make and colour, a good way to confirm a best guess. The app itself sends nothing; the checker can't be pre-filled from a link, hence the copy.

  DVLA also has a Vehicle Enquiry API that could show this in the app, but it needs each user's own key and isn't taking new registrations at the moment.

## How it works

All in the `:plates` module ([android/plates](../android/plates)), plain Java so it's tested on a computer with the same code the phone runs:

1. **Frames.** The full-quality clip is decoded in order by the phone's hardware decoder (`VideoFrames.java`), reading pixels straight from its YUV output.
2. **Finding plates** (`PlateDetector`): five frames a second, then fifteen a second for the next second whenever a plate turns up (`PlateScanner`). Detection is the slow part.
3. **Reading them** (`PlateReader`): each plate is cut out, stretched to 128 × 64 and read: a probability for every character in each of 10 positions, and which country the plate looks like.
4. **Following them** (`PlateTracker`): sightings close together on screen, or reading nearly the same a moment apart, are one plate. Their probabilities are added up, weighted by detector confidence and plate size, so several blurred frames combine into one reading.
5. **British shapes** (`PlateText`): when the plate looks British, the decoder picks the best-fitting format (current "AB12 CDE", or the older prefix "A123 BCD" and suffix "ABC 123D") and limits each position to a letter or a digit, which fixes O/0, I/1, B/8 and S/5.
6. **Colour** (`CarColour`): the bodywork just above the plate, judged against the plate's own brightness (plates are white or yellow), so a white car in dull light isn't called silver.

Readings under 60% confidence are shown as a "best guess", with the picture so you can judge for yourself.

## Models

| File | Model | Licence |
| --- | --- | --- |
| `assets/plates/plate-detector.onnx` | [open-image-models](https://github.com/ankandrew/open-image-models) `yolo-v9-t-384-license-plates-end2end` | MIT |
| `assets/plates/plate-reader.onnx` | [fast-plate-ocr](https://github.com/ankandrew/fast-plate-ocr) `cct-s-v2-global` | MIT |

Both run with [ONNX Runtime](https://onnxruntime.ai) (MIT). See [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

Detector size is a trade between speed and finding far-off plates. Local benchmarks on a 30 s, 1080p clip gave these approximate whole-pipeline times:

| Detector | Approximate time | Use in the app |
| --- | --- | --- |
| 640 px | 54 s | Too slow for interactive use |
| 512 px | Not used | Intermediate option |
| 384 px | 27 s | Used: the best speed/accuracy balance found locally |

Timings vary significantly by device and clip. No phone model, incident timestamps, plate text, or other footage identifiers are recorded here. You can compare detectors on your own local clip with `./gradlew :plates:test --tests '*SampleClip*' -PplatesDetector=<file.onnx>`.

The larger reader (`cct-s`) is used over the smaller `cct-xs`: reading costs little next to detection.

## Accuracy

Accuracy was evaluated with synthetic plates and locally held test footage. Real clips, plate images, plate text, colours, and incident timestamps are not committed. Very small or distant plates remain difficult to read, so results below 60% confidence are always labelled as a best guess.

## Tests

```sh
cd android
./gradlew :plates:test
```

Unit tests cover decoding, tracking, colour and sampling with stand-in models. `SyntheticPlateTest` runs the real reader on a plate drawn in code. `SampleClipTest` runs the whole pipeline on real footage, but only where you've extracted some locally (it's skipped otherwise):

```sh
python tools/extract_frames.py samples/sample.MP4
```

Real clips stay in the git-ignored `samples/` folder, because they show other people's plates.

The tests use the desktop ONNX Runtime 1.23.2, the last with Intel Mac support; the app uses 1.31.0 on Android. The Java API is the same.
