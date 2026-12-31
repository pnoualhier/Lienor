import {
  EventStatus,
  EventType,
  MsgType,
  Preset,
  ReceiptType,
  RelationType,
  Visibility,
  type MatrixClient,
  type MatrixEvent,
  type Room,
} from 'matrix-js-sdk';
import { EventShieldColour, EventShieldReason } from 'matrix-js-sdk/lib/crypto-api';
import { classifyAttachmentKind, uploadEncryptedMedia } from './encryptedMedia.ts';
import type {
  MediaAttachmentMeta,
  MessageDeliveryStatus,
  MessageShieldStatus,
  ReactionSummary,
  ReplyPreview,
  RoomMemberInfo,
  RoomSummary,
  TimelineMessage,
} from './types.ts';

/** Standard irreversible E2EE room state injected at every room creation. */
const INITIAL_ENCRYPTION_STATE = {
  type: EventType.RoomEncryption,
  state_key: '',
  content: {
    algorithm: 'm.megolm.v1.aes-sha2',
    rotation_period_ms: 604800000, // 7 days
    rotation_period_msgs: 100,
  },
};

function assertRoomEncrypted(client: MatrixClient, roomId: string): void {
  if (!client.isRoomEncrypted(roomId)) {
    throw new Error(
      'Envoi bloqué : cette conversation n’est pas chiffrée de bout en bout. Lienor refuse d’envoyer des messages en clair.',
    );
  }
}

export async function createEncryptedDirectRoom(
  client: MatrixClient,
  targetUserId: string,
): Promise<string> {
  const res = await client.createRoom({
    preset: Preset.TrustedPrivateChat,
    visibility: Visibility.Private,
    is_direct: true,
    invite: [targetUserId.trim()],
    initial_state: [
      INITIAL_ENCRYPTION_STATE,
      {
        type: EventType.RoomHistoryVisibility,
        state_key: '',
        content: { history_visibility: 'invited' },
      },
    ],
  });
  return res.room_id;
}

export async function createEncryptedGroupRoom(
  client: MatrixClient,
  params: {
    name: string;
    topic?: string;
    inviteUserIds: string[];
    avatarFile?: File | null;
  },
): Promise<string> {
  const invites = Array.from(
    new Set(params.inviteUserIds.map((u) => u.trim()).filter((u) => u.startsWith('@'))),
  );
  const res = await client.createRoom({
    name: params.name.trim(),
    topic: params.topic?.trim() || undefined,
    preset: Preset.PrivateChat,
    visibility: Visibility.Private,
    invite: invites,
    initial_state: [
      INITIAL_ENCRYPTION_STATE,
      {
        type: EventType.RoomHistoryVisibility,
        state_key: '',
        content: { history_visibility: 'invited' },
      },
    ],
  });

  if (params.avatarFile) {
    await updateRoomAvatar(client, res.room_id, params.avatarFile);
  }
  return res.room_id;
}

export async function updateRoomName(
  client: MatrixClient,
  roomId: string,
  name: string,
): Promise<void> {
  await client.setRoomName(roomId, name.trim());
}

export async function updateRoomAvatar(
  client: MatrixClient,
  roomId: string,
  file: File,
): Promise<void> {
  if (!file.type.startsWith('image/')) {
    throw new Error('L’avatar du groupe doit être une image.');
  }
  const upload = await client.uploadContent(file, {
    type: file.type,
    includeFilename: false,
  });
  await client.sendStateEvent(roomId, EventType.RoomAvatar, { url: upload.content_uri }, '');
}

export async function inviteMemberToRoom(
  client: MatrixClient,
  roomId: string,
  userId: string,
): Promise<void> {
  await client.invite(roomId, userId.trim());
}

export async function kickMemberFromRoom(
  client: MatrixClient,
  roomId: string,
  userId: string,
  reason?: string,
): Promise<void> {
  await client.kick(roomId, userId.trim(), reason);
}

export async function setMemberPowerLevel(
  client: MatrixClient,
  roomId: string,
  userId: string,
  level: 0 | 50 | 100,
): Promise<void> {
  await client.setPowerLevel(roomId, userId, level);
}

export async function sendEncryptedTextMessage(
  client: MatrixClient,
  roomId: string,
  body: string,
  replyTo?: TimelineMessage | null,
): Promise<void> {
  assertRoomEncrypted(client, roomId);
  const content: Record<string, unknown> = {
    msgtype: MsgType.Text,
    body: body.trim(),
  };
  if (replyTo) {
    content['m.relates_to'] = {
      'm.in_reply_to': {
        event_id: replyTo.eventId,
      },
    };
  }
  await client.sendEvent(roomId, EventType.RoomMessage, content as never);
}

export async function editEncryptedTextMessage(
  client: MatrixClient,
  roomId: string,
  targetEventId: string,
  newBody: string,
): Promise<void> {
  assertRoomEncrypted(client, roomId);
  const trimmed = newBody.trim();
  const content = {
    msgtype: MsgType.Text,
    body: `* ${trimmed}`,
    'm.new_content': {
      msgtype: MsgType.Text,
      body: trimmed,
    },
    'm.relates_to': {
      rel_type: RelationType.Replace,
      event_id: targetEventId,
    },
  };
  await client.sendEvent(roomId, EventType.RoomMessage, content as never);
}

export async function sendEncryptedAttachmentMessage(
  client: MatrixClient,
  roomId: string,
  file: File,
  caption?: string,
  durationMs?: number,
): Promise<void> {
  assertRoomEncrypted(client, roomId);
  const uploaded = await uploadEncryptedMedia(client, file);
  const kind = classifyAttachmentKind(file.type);
  const msgtype =
    kind === 'image'
      ? MsgType.Image
      : kind === 'video'
        ? MsgType.Video
        : kind === 'audio'
          ? MsgType.Audio
          : MsgType.File;

  const info: Record<string, unknown> = {
    mimetype: file.type || 'application/octet-stream',
    size: file.size,
  };
  if (uploaded.width) info['w'] = uploaded.width;
  if (uploaded.height) info['h'] = uploaded.height;
  if (typeof durationMs === 'number' && durationMs > 0) info['duration'] = Math.round(durationMs);
  if (uploaded.thumbnailFile) {
    info['thumbnail_file'] = uploaded.thumbnailFile;
    if (uploaded.thumbnailInfo) info['thumbnail_info'] = uploaded.thumbnailInfo;
  }

  const content: Record<string, unknown> = {
    msgtype,
    body: caption?.trim() || file.name,
    filename: file.name,
    file: uploaded.encryptedFile,
    info,
  };

  await client.sendEvent(roomId, EventType.RoomMessage, content as never);
}

export async function toggleReaction(
  client: MatrixClient,
  roomId: string,
  targetEventId: string,
  key: string,
  existingMyReactionEventId: string | null,
): Promise<void> {
  assertRoomEncrypted(client, roomId);
  if (existingMyReactionEventId) {
    await client.redactEvent(roomId, existingMyReactionEventId);
    return;
  }
  await client.sendEvent(roomId, EventType.Reaction, {
    'm.relates_to': {
      rel_type: RelationType.Annotation,
      event_id: targetEventId,
      key,
    },
  });
}

export async function redactMessage(
  client: MatrixClient,
  roomId: string,
  eventId: string,
): Promise<void> {
  await client.redactEvent(roomId, eventId);
}

export async function togglePinMessage(
  client: MatrixClient,
  room: Room,
  eventId: string,
): Promise<void> {
  const pinnedEvent = room.currentState.getStateEvents(EventType.RoomPinnedEvents, '');
  const current: string[] = Array.isArray(pinnedEvent?.getContent()?.['pinned'])
    ? (pinnedEvent.getContent()['pinned'] as string[])
    : [];
  const next = current.includes(eventId)
    ? current.filter((id) => id !== eventId)
    : [...current, eventId];
  await client.sendStateEvent(room.roomId, EventType.RoomPinnedEvents, { pinned: next }, '');
}

export async function markRoomRead(client: MatrixClient, room: Room): Promise<void> {
  const timeline = room.getLiveTimeline().getEvents();
  const last = timeline[timeline.length - 1];
  if (!last || !last.getId()) {
    return;
  }
  try {
    await client.sendReadReceipt(last, ReceiptType.Read);
  } catch {
    // Non-fatal if offline or read receipts restricted.
  }
}

export async function sendTypingIndicator(
  client: MatrixClient,
  roomId: string,
  isTyping: boolean,
): Promise<void> {
  try {
    await client.sendTyping(roomId, isTyping, 10000);
  } catch {
    // Ignore transient typing notification errors.
  }
}

export async function loadOlderMessages(client: MatrixClient, room: Room): Promise<boolean> {
  const prevLen = room.getLiveTimeline().getEvents().length;
  await client.scrollback(room, 30);
  return room.getLiveTimeline().getEvents().length > prevLen;
}

function shieldReasonLabel(reason: EventShieldReason | null): string | null {
  switch (reason) {
    case EventShieldReason.UNVERIFIED_IDENTITY:
      return 'Identité de l’expéditeur non vérifiée';
    case EventShieldReason.UNSIGNED_DEVICE:
      return 'Envoyé depuis un appareil non vérifié';
    case EventShieldReason.UNKNOWN_DEVICE:
      return 'Envoyé depuis un appareil inconnu ou révoqué';
    case EventShieldReason.AUTHENTICITY_NOT_GUARANTEED:
      return 'Authenticité non garantie (clé transférée)';
    case EventShieldReason.VERIFICATION_VIOLATION:
      return 'Alerte : l’identité vérifiée de ce membre a changé';
    case EventShieldReason.MISMATCHED_SENDER:
      return 'Alerte : incohérence cryptographique sur l’expéditeur';
    default:
      return null;
  }
}

function extractMediaMeta(
  content: Record<string, unknown>,
  roomEncrypted: boolean,
): MediaAttachmentMeta | null {
  const msgtype = String(content['msgtype'] ?? '');
  if (
    msgtype !== MsgType.Image &&
    msgtype !== MsgType.Video &&
    msgtype !== MsgType.Audio &&
    msgtype !== MsgType.File
  ) {
    return null;
  }

  const info = (content['info'] as Record<string, unknown> | undefined) ?? {};
  const mimetype = String(info['mimetype'] ?? 'application/octet-stream');
  const encryptedFile = (content['file'] as MediaAttachmentMeta['encryptedFile']) ?? null;
  const thumbnailFile = (info['thumbnail_file'] as MediaAttachmentMeta['thumbnailFile']) ?? null;

  return {
    kind:
      msgtype === MsgType.Image
        ? 'image'
        : msgtype === MsgType.Video
          ? 'video'
          : msgtype === MsgType.Audio
            ? 'audio'
            : 'file',
    filename: String(content['filename'] ?? content['body'] ?? 'fichier'),
    mimetype,
    size: typeof info['size'] === 'number' ? info['size'] : null,
    encryptedFile,
    roomEncrypted,
    mxcUrl: typeof content['url'] === 'string' ? content['url'] : null,
    thumbnailFile,
    thumbnailMxcUrl: typeof info['thumbnail_url'] === 'string' ? info['thumbnail_url'] : null,
    width: typeof info['w'] === 'number' ? info['w'] : undefined,
    height: typeof info['h'] === 'number' ? info['h'] : undefined,
    durationMs: typeof info['duration'] === 'number' ? info['duration'] : undefined,
  };
}

function getDeliveryStatus(ev: MatrixEvent, room: Room, myUserId: string): MessageDeliveryStatus {
  const status = ev.status;
  if (status === EventStatus.CANCELLED || status === EventStatus.NOT_SENT) return 'failed';
  if (status === EventStatus.SENDING || status === EventStatus.QUEUED || status === EventStatus.ENCRYPTING) {
    return 'sending';
  }
  const eventId = ev.getId();
  if (eventId && ev.getSender() === myUserId) {
    const readers = room.getUsersReadUpTo(ev);
    if (readers.some((u) => u !== myUserId)) {
      return 'read';
    }
  }
  return 'sent';
}

export function getPinnedEventIds(room: Room): string[] {
  const stateEv = room.currentState.getStateEvents(EventType.RoomPinnedEvents, '');
  const list = stateEv?.getContent()?.['pinned'];
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
}

export function getRoomSummaries(client: MatrixClient): RoomSummary[] {
  const myUserId = client.getUserId() ?? '';
  const rooms = client.getRooms();

  const summaries: RoomSummary[] = [];
  for (const room of rooms) {
    const membership = room.getMyMembership();
    if (membership !== 'join' && membership !== 'invite') {
      continue;
    }

    const myMember = room.getMember(myUserId);
    const joinedMembers = room.getJoinedMembers();
    const isDirect = joinedMembers.length <= 2 && room.getDMInviter() !== undefined
      ? true
      : Object.values(room.getJoinedMembers()).length === 2 && !room.currentState.getStateEvents(EventType.RoomName, '');
    const isEncrypted = client.isRoomEncrypted(room.roomId);
    const pinnedEventIds = getPinnedEventIds(room);

    const events = room.getLiveTimeline().getEvents();
    let lastMsg: MatrixEvent | null = null;
    for (let i = events.length - 1; i >= 0; i--) {
      const candidate = events[i];
      if (!candidate) continue;
      if (candidate.getType() === EventType.RoomMessage || candidate.getType() === EventType.RoomMessageEncrypted) {
        const rel = candidate.getContent()['m.relates_to'] as Record<string, unknown> | undefined;
        if (rel?.['rel_type'] === RelationType.Replace) continue;
        lastMsg = candidate;
        break;
      }
    }

    let lastPreview = membership === 'invite' ? 'Invitation à rejoindre' : 'Aucun message';
    let lastTs = room.getLastActiveTimestamp();
    let lastSender: string | null = null;
    let lastEncrypted = false;

    if (lastMsg) {
      lastTs = lastMsg.getTs();
      lastSender = lastMsg.sender?.name || lastMsg.getSender() || null;
      lastEncrypted = lastMsg.isEncrypted();
      if (lastMsg.isRedacted()) {
        lastPreview = 'Message supprimé';
      } else if (lastMsg.isDecryptionFailure()) {
        lastPreview = 'Impossible de déchiffrer ce message';
      } else if (isEncrypted && !lastMsg.isEncrypted()) {
        lastPreview = 'Message non chiffré bloqué dans une conversation E2EE';
      } else {
        const c = lastMsg.getContent();
        if (c['msgtype'] === MsgType.Image) lastPreview = 'Photo chiffrée';
        else if (c['msgtype'] === MsgType.Video) lastPreview = 'Vidéo chiffrée';
        else if (c['msgtype'] === MsgType.Audio) lastPreview = 'Audio chiffré';
        else if (c['msgtype'] === MsgType.File) lastPreview = `Fichier : ${String(c['filename'] ?? c['body'] ?? '')}`;
        else lastPreview = String(c['body'] ?? '');
      }
    }

    const typingUsers = room
      .getMembers()
      .filter((m) => m.typing && m.userId !== myUserId)
      .map((m) => m.name);

    const inviterId = room.getDMInviter();
    const inviterName = inviterId ? room.getMember(inviterId)?.name || inviterId : null;

    summaries.push({
      roomId: room.roomId,
      name: room.name || 'Conversation privée',
      avatarMxc: room.getMxcAvatarUrl() || null,
      isDirect,
      isEncrypted,
      membership,
      unreadCount: room.getUnreadNotificationCount() || 0,
      highlightCount: 0,
      lastMessagePreview: lastPreview,
      lastMessageTimestamp: lastTs,
      lastMessageSender: lastSender,
      lastMessageEncrypted: lastEncrypted,
      typingUsers,
      pinnedEventIds,
      memberCount: joinedMembers.length,
      myPowerLevel: myMember?.powerLevel ?? 0,
      inviterName,
    });
  }

  return summaries.sort((a, b) => {
    if (a.membership !== b.membership) return a.membership === 'invite' ? -1 : 1;
    return b.lastMessageTimestamp - a.lastMessageTimestamp;
  });
}

export async function buildRoomTimelineMessages(
  client: MatrixClient,
  room: Room,
): Promise<TimelineMessage[]> {
  const myUserId = client.getUserId() ?? '';
  const crypto = client.getCrypto();
  const events = room.getLiveTimeline().getEvents();
  const pinnedSet = new Set(getPinnedEventIds(room));
  const roomEncrypted = client.isRoomEncrypted(room.roomId);

  // Collect edits (m.replace) and reactions (m.annotation)
  const latestEditByEvent = new Map<string, MatrixEvent>();
  const reactionsByEvent = new Map<string, Map<string, { count: number; reactedByMe: boolean; myEventId: string | null; senders: string[] }>>();
  const eventById = new Map<string, MatrixEvent>();

  for (const ev of events) {
    const id = ev.getId();
    if (id) {
      eventById.set(id, ev);
    }
    if (ev.isRedacted()) {
      continue;
    }
    // Do not use plaintext edits/reactions injected into an E2EE room as metadata.
    if (roomEncrypted && !ev.isEncrypted()) {
      continue;
    }
    const content = ev.getContent();
    const rel = content['m.relates_to'] as Record<string, unknown> | undefined;
    if (ev.getType() === EventType.RoomMessage && rel?.['rel_type'] === RelationType.Replace) {
      const targetId = typeof rel['event_id'] === 'string' ? rel['event_id'] : null;
      if (targetId && ev.getSender() === eventById.get(targetId)?.getSender()) {
        latestEditByEvent.set(targetId, ev);
      }
    } else if (ev.getType() === EventType.Reaction && rel?.['rel_type'] === RelationType.Annotation) {
      const targetId = typeof rel['event_id'] === 'string' ? rel['event_id'] : null;
      const key = typeof rel['key'] === 'string' ? rel['key'] : null;
      if (targetId && key) {
        let map = reactionsByEvent.get(targetId);
        if (!map) {
          map = new Map();
          reactionsByEvent.set(targetId, map);
        }
        const entry = map.get(key) ?? { count: 0, reactedByMe: false, myEventId: null, senders: [] };
        entry.count += 1;
        const sender = ev.getSender() ?? '';
        entry.senders.push(ev.sender?.name || sender);
        if (sender === myUserId) {
          entry.reactedByMe = true;
          entry.myEventId = ev.getId() ?? null;
        }
        map.set(key, entry);
      }
    }
  }

  const messages: TimelineMessage[] = [];
  for (const ev of events) {
    if (ev.getType() !== EventType.RoomMessage && ev.getType() !== EventType.RoomMessageEncrypted) {
      continue;
    }
    const blockedUnencrypted = roomEncrypted && !ev.isEncrypted() && !ev.isRedacted();
    const rawContent = blockedUnencrypted ? {} : ev.getContent();
    const rel = rawContent['m.relates_to'] as Record<string, unknown> | undefined;
    if (rel?.['rel_type'] === RelationType.Replace) {
      continue;
    }

    const eventId = ev.getId() ?? ev.getTxnId() ?? String(ev.getTs());
    const editEv = blockedUnencrypted ? undefined : latestEditByEvent.get(eventId);
    const effectiveContent = blockedUnencrypted ? {} : (
      editEv?.getContent()['m.new_content'] as Record<string, unknown> | undefined
    ) ?? rawContent;

    const isDecryptionError = ev.isDecryptionFailure();
    const isEncrypted = ev.isEncrypted();

    let shieldStatus: MessageShieldStatus = 'unencrypted';
    let shieldReason: string | null = null;

    if (isDecryptionError) {
      shieldStatus = 'decryption_error';
      shieldReason = 'Clé de déchiffrement manquante sur cet appareil';
    } else if (isEncrypted && crypto) {
      const encInfo = await crypto.getEncryptionInfoForEvent(ev).catch(() => null);
      if (!encInfo) {
        shieldStatus = 'unverified';
        shieldReason = 'Vérification cryptographique en attente';
      } else if (encInfo.shieldColour === EventShieldColour.RED) {
        shieldStatus = 'violation';
        shieldReason = shieldReasonLabel(encInfo.shieldReason) ?? 'Alerte cryptographique';
      } else if (encInfo.shieldColour === EventShieldColour.GREY) {
        shieldStatus = 'unverified';
        shieldReason = shieldReasonLabel(encInfo.shieldReason) ?? 'Appareil non vérifié';
      } else {
        // The SDK uses non-strict shield semantics: NONE can also mean an unverified sender.
        // Never turn that into a false "verified" indicator.
        shieldStatus = 'unverified';
        shieldReason = 'Vérification cryptographique non garantie par le SDK';
      }
    } else if (roomEncrypted && !isEncrypted && !ev.isRedacted()) {
      shieldStatus = 'unencrypted';
      shieldReason = 'Message reçu sans chiffrement dans un salon chiffré';
    } else if (!roomEncrypted) {
      shieldStatus = 'unencrypted';
      shieldReason = 'Conversation non chiffrée';
    }

    // Resolve reply target preview
    let replyTo: ReplyPreview | null = null;
    const inReply = rel?.['m.in_reply_to'] as Record<string, unknown> | undefined;
    const replyEventId = typeof inReply?.['event_id'] === 'string' ? inReply['event_id'] : null;
    if (replyEventId) {
      const target = eventById.get(replyEventId);
      if (target) {
        replyTo = {
          eventId: replyEventId,
          senderId: target.getSender() ?? '',
          senderName: target.sender?.name || target.getSender() || 'Membre',
          body: target.isRedacted()
            ? 'Message supprimé'
            : target.isDecryptionFailure()
              ? 'Message non déchiffré'
              : roomEncrypted && !target.isEncrypted()
                ? 'Message non chiffré bloqué dans une conversation E2EE'
                : String(target.getContent()['body'] ?? ''),
        };
      }
    }

    const reactionsMap = reactionsByEvent.get(eventId);
    const reactions: ReactionSummary[] = reactionsMap
      ? Array.from(reactionsMap.entries()).map(([key, v]) => ({ key, ...v }))
      : [];

    const readBy = room
      .getUsersReadUpTo(ev)
      .filter((u) => u !== myUserId && u !== ev.getSender())
      .map((userId) => ({
        userId,
        displayName: room.getMember(userId)?.name || userId,
        ts: null,
      }));

    messages.push({
      eventId,
      localId: ev.getTxnId() ?? eventId,
      roomId: room.roomId,
      senderId: ev.getSender() ?? '',
      senderName: ev.sender?.name || ev.getSender() || 'Membre',
      senderAvatarMxc: ev.sender?.getMxcAvatarUrl() || null,
      isOwn: ev.getSender() === myUserId,
      timestamp: ev.getTs(),
      msgtype: String(effectiveContent['msgtype'] ?? ''),
      body: ev.isRedacted()
        ? 'Message supprimé'
        : isDecryptionError
          ? 'Message chiffré impossible à déchiffrer sur cet appareil.'
          : blockedUnencrypted
            ? 'Message non chiffré bloqué dans une conversation E2EE.'
            : String(effectiveContent['body'] ?? ''),
      isEdited: Boolean(editEv),
      isRedacted: ev.isRedacted(),
      isPinned: pinnedSet.has(eventId),
      isDecryptionError,
      decryptionErrorCode: isDecryptionError ? String(ev.decryptionFailureReason ?? 'UNKNOWN') : null,
      isEncrypted,
      shieldStatus,
      shieldReason,
      deliveryStatus: getDeliveryStatus(ev, room, myUserId),
      readBy,
      reactions,
      replyTo,
      media: ev.isRedacted() || isDecryptionError || blockedUnencrypted
        ? null
        : extractMediaMeta(effectiveContent, roomEncrypted),
    });
  }

  return messages;
}

export async function getRoomMembersInfo(
  client: MatrixClient,
  room: Room,
): Promise<RoomMemberInfo[]> {
  const crypto = client.getCrypto();
  const members = room.getMembers().filter((m) => m.membership === 'join' || m.membership === 'invite');

  const result: RoomMemberInfo[] = await Promise.all(
    members.map(async (m) => {
      let trustStatus: RoomMemberInfo['trustStatus'] = 'unknown';
      if (crypto) {
        const status = await crypto.getUserVerificationStatus(m.userId).catch(() => null);
        if (status) {
          if (status.isCrossSigningVerified()) trustStatus = 'verified';
          else if (status.wasCrossSigningVerified()) trustStatus = 'changed';
          else trustStatus = 'unverified';
        }
      }
      return {
        userId: m.userId,
        displayName: m.name || m.userId,
        avatarMxc: m.getMxcAvatarUrl() || null,
        membership: (m.membership as RoomMemberInfo['membership']) ?? 'join',
        powerLevel: m.powerLevel ?? 0,
        trustStatus,
      };
    }),
  );

  return result.sort((a, b) => b.powerLevel - a.powerLevel || a.displayName.localeCompare(b.displayName));
}
