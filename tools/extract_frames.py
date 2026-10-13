"""
Extract frames from a dash cam clip for the plate reader's local sample test
(android/plates/src/test/.../SampleClipTest.java).

    python tools/extract_frames.py samples/sample.MP4

writes samples/frames/sample/<milliseconds>.jpg, 15 a second (enough for
the scanner's closest look). Needs Python 3 with opencv-python. Real clips
show other people's plates: samples/ is git-ignored, keep it that way.
"""
import pathlib
import sys

import cv2

FRAMES_PER_SECOND = 15


def main(clip: str) -> None:
    source = pathlib.Path(clip)
    out = source.parent / 'frames' / source.stem
    out.mkdir(parents=True, exist_ok=True)
    video = cv2.VideoCapture(str(source))
    fps = video.get(cv2.CAP_PROP_FPS)
    step = max(1, round(fps / FRAMES_PER_SECOND))
    index = saved = 0
    while True:
        ok, frame = video.read()
        if not ok:
            break
        if index % step == 0:
            cv2.imwrite(str(out / f'{round(index / fps * 1000):06d}.jpg'), frame, [cv2.IMWRITE_JPEG_QUALITY, 95])
            saved += 1
        index += 1
    print(f'{saved} frames extracted')


if __name__ == '__main__':
    main(sys.argv[1])
