import { nameLookup } from '../enumNames';

/**
 * GFDI message type IDs, taken from the name table in the APK (`r0d.c(int)`)
 * and the frame logger (`g54.java`, `e54.java`).
 */
export const MessageType = {
  Response: 5000,
  DownloadFile: 5002,
  UploadFile: 5003,
  FileData: 5004,
  CreateFile: 5005,
  DeleteFile: 5006,
  DirectoryFilter: 5007,
  SetFileFlags: 5008,
  FileReady: 5009,
  WeatherRequest: 5014,
  WeatherAlert: 5015,
  LiveTrackTrackingRequest: 5016,
  CancelFileTransfer: 5022,
  BatteryStatus: 5023,
  DeviceInformation: 5024,
  LiveTrackStopTracking: 5025,
  SetDeviceSettings: 5026,
  QueuedDownload: 5027,
  EphemerisRequest: 5028,
  EphemerisData: 5029,
  SystemEvent: 5030,
  SupportedFileTypes: 5031,
  GncsNotificationSource: 5033,
  GncsControlPoint: 5034,
  GncsDataSource: 5035,
  GncsNotificationSubscription: 5036,
  SyncRequest: 5037,
  FindMyPhone: 5039,
  CancelFindMyPhone: 5040,
  MusicControl: 5041,
  MusicControlCapabilities: 5042,
  ProtobufRequest: 5043,
  ProtobufResponse: 5044,
  CancelProtobuf: 5045,
  LiveTrackAutoStartTracking: 5046,
  LiveTrackAutoStartCancel: 5047,
  LiveTrackAutoStartFailure: 5048,
  MusicEntityUpdate: 5049,
  Configuration: 5050,
  CurrentTime: 5052,
  AuthNegotiationBegin: 5101,
  LtkReconnect: 5102,
  StkBeginGeneration: 5103,
  ConfirmNumber: 5104,
  StkRandNumber: 5105,
  StkGenerationStatus: 5106,
  LtkKeyDistribution: 5107,
  SessionKeyDistribution: 5108,
  SessionKeyVerification: 5109,
  PasskeyRedisplay: 5110,
  SecureSession: 5111,
  OutOfBandPasskeyData: 5112,
} as const;

/** Human-readable name for a message ID, e.g. 5024 -> "DeviceInformation". */
export const messageTypeName = nameLookup(MessageType);

/** Status byte carried in every Response (5000) message. Mirrors the app's `xj8` enum. */
export const ResponseStatus = {
  Ack: 0,
  Nak: 1,
  UnknownOrNotSupported: 2,
  CobsDecoderError: 3,
  CrcError: 4,
  LengthError: 5,
} as const;

export type ResponseStatusCode = (typeof ResponseStatus)[keyof typeof ResponseStatus];

export const responseStatusName = nameLookup(ResponseStatus);
