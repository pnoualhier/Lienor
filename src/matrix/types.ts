import type { EncryptedFile } from 'matrix-js-sdk/lib/@types/media';
import type { ShowSasCallbacks, VerificationPhase } from 'matrix-js-sdk/lib/crypto-api';

export type MatrixConnectionStatus =
  | 'disconnected'
  | 'restoring'
  | 'connecting'
  | 'syncing'
  | 'ready'
  | 'reconnecting'
  | 'tab_locked'
  | 'error';

export interface StoredMatrixSession {
  baseUrl: string;
  userId: string;
  deviceId: string;
  accessToken: string;
  deviceDisplayName: string;
  createdAt: string;
}

export interface MatrixDeviceEntry {
  deviceId: string;
  displayName: string;
  lastSeenTs: number | null;
  lastSeenIp: string | null;
  isCurrent: boolean;
  verificationStatus: 'verified' | 'unverified' | 'unknown';
}

export type KeyBackupPhase =
  | 'not_configured'
  | 'unknown'
  | 'pending'
  | 'confirmed'
  | 'failed';

export interface KeyBackupState {
  crossSigningReady: boolean;
  secretStorageReady: boolean;
  backupEnabled: boolean;
  backupVersion: string | null;
  backupTrusted: boolean;
  /** False until the first SDK/server state check has completed. */
  backupChecked: boolean;
  /** Null means that the SDK has not reported a queue count yet. */
  pendingKeysCount: number | null;
  /** Last explicit SDK backup error, retained until new progress or re-enabling. */
  backupError: string | null;
}

export interface ActiveVerificationState {
  id: string;
  otherUserId: string;
  otherDeviceId: string | null;
  isSelfVerification: boolean;
  initiatedByMe: boolean;
  phase: VerificationPhase;
  sasCallbacks: ShowSasCallbacks | null;
  error: string | null;
  pending: boolean;
}

export type MessageShieldStatus =
  | 'verified'
  | 'unverified'
  | 'violation'
  | 'decryption_error'
  | 'unencrypted';

export type MessageDeliveryStatus = 'sending' | 'sent' | 'read' | 'failed';

export interface ReactionSummary {
  key: string;
  count: number;
  reactedByMe: boolean;
  myEventId: string | null;
  senders: string[];
}

export interface ReplyPreview {
  eventId: string;
  senderId: string;
  senderName: string;
  body: string;
}

export interface MediaAttachmentMeta {
  kind: 'image' | 'video' | 'audio' | 'file';
  filename: string;
  mimetype: string;
  size: number | null;
  encryptedFile: EncryptedFile | null;
  /** True when the containing room requires E2EE; plaintext media must be refused. */
  roomEncrypted: boolean;
  mxcUrl: string | null;
  thumbnailFile: EncryptedFile | null;
  thumbnailMxcUrl: string | null;
  width?: number;
  height?: number;
  durationMs?: number;
}

export interface TimelineMessage {
  eventId: string;
  localId: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderAvatarMxc: string | null;
  isOwn: boolean;
  timestamp: number;
  msgtype: string;
  body: string;
  isEdited: boolean;
  isRedacted: boolean;
  isPinned: boolean;
  isDecryptionError: boolean;
  decryptionErrorCode: string | null;
  isEncrypted: boolean;
  shieldStatus: MessageShieldStatus;
  shieldReason: string | null;
  deliveryStatus: MessageDeliveryStatus;
  readBy: Array<{ userId: string; displayName: string; ts: number | null }>;
  reactions: ReactionSummary[];
  replyTo: ReplyPreview | null;
  media: MediaAttachmentMeta | null;
}

export interface RoomMemberInfo {
  userId: string;
  displayName: string;
  avatarMxc: string | null;
  membership: 'join' | 'invite' | 'leave' | 'ban' | 'knock';
  powerLevel: number;
  trustStatus: 'verified' | 'unverified' | 'changed' | 'unknown';
}

export interface RoomSummary {
  roomId: string;
  name: string;
  avatarMxc: string | null;
  isDirect: boolean;
  isEncrypted: boolean;
  membership: 'join' | 'invite';
  unreadCount: number;
  highlightCount: number;
  lastMessagePreview: string;
  lastMessageTimestamp: number;
  lastMessageSender: string | null;
  lastMessageEncrypted: boolean;
  typingUsers: string[];
  pinnedEventIds: string[];
  memberCount: number;
  myPowerLevel: number;
  inviterName: string | null;
}

export interface DirectoryMemberHint {
  username: string;
  displayName: string;
  matrixUserId: string;
}

export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024; // 50 MB (aligned with Synapse/Caddy)
export const QUICK_REACTIONS = ['❤️', '👍', '😂', '😮', '🙏', '🎉'] as const;
