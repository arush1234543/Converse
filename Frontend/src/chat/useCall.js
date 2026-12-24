// Voice, video and screen-share calls. The server only introduces people;
// audio and video go directly between browsers (one connection per person).
//
// The person joining sends the offers. Every connection has an audio and a
// video channel from the start, so turning the camera on or sharing the screen
// just swaps the track, without renegotiating.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { connectSocket, request } from "../socket/socket.js";

const BLOCKED =
  "Camera or microphone is blocked. Allow access in your browser, or open the app in its own tab.";

async function getMedia(video) {
  if (!navigator.mediaDevices) {
    throw new Error("Calls need a secure (https) connection.");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: video ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
    });
  } catch {
    if (!video) throw new Error(BLOCKED);
    // No camera: still join with sound.
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      throw new Error(BLOCKED);
    }
  }
}

const newSession = (fields) => ({
  callId: null,
  stream: new MediaStream(),
  micTrack: null,
  camTrack: null,
  screenTrack: null,
  preview: null,
  muted: false,
  startedAt: null,
  peers: new Map(), // user id -> peer
  states: new Map(), // user id -> what they announced
  early: new Map(), // user id -> ICE candidates that came too soon
  ...fields,
});

const snapshot = (s) => ({
  phase: s.phase,
  callId: s.callId,
  conversationId: s.conversationId,
  video: s.video,
  from: s.from,
  muted: s.muted,
  cameraOn: Boolean(s.camTrack),
  sharing: Boolean(s.screenTrack),
  preview: s.preview,
  startedAt: s.startedAt,
  peers: [...s.peers].map(([id, peer]) => ({
    id,
    stream: peer.stream,
    connected: peer.connected,
    muted: false,
    camera: s.video,
    sharing: false,
    ...s.states.get(id),
  })),
});

const videoTrack = (s) => s.screenTrack ?? s.camTrack;

const STATE_CHANGES = {
  "call:mute": { muted: true },
  "call:unmute": { muted: false },
  "call:camera-on": { camera: true },
  "call:camera-off": { camera: false },
  "call:screen-share-start": { sharing: true },
  "call:screen-share-stop": { sharing: false },
};

export default function useCall(me, { iceServers, onNotice }) {
  const [call, setCall] = useState(null);
  const session = useRef(null);
  const latest = useRef({});
  useEffect(() => {
    latest.current = { iceServers, onNotice };
  });

  const refresh = useCallback(() => {
    setCall(session.current ? snapshot(session.current) : null);
  }, []);

  const notice = useCallback((text) => latest.current.onNotice?.(text), []);

  const cleanup = useCallback(() => {
    const s = session.current;
    if (!s) return;
    session.current = null;
    for (const { pc } of s.peers.values()) pc.close();
    for (const track of [s.micTrack, s.camTrack, s.screenTrack]) track?.stop();
    refresh();
  }, [refresh]);

  const hangUp = useCallback(() => {
    const s = session.current;
    if (s?.callId) {
      const event = s.phase === "incoming" ? "call:reject" : "call:end";
      request(event, { callId: s.callId }).catch(() => {});
    }
    cleanup();
  }, [cleanup]);

  const updatePreview = (s) => {
    const track = videoTrack(s);
    s.preview = track ? new MediaStream([track]) : null;
  };

  const attachMedia = useCallback(
    async (s) => {
      const stream = await getMedia(s.video);
      if (session.current !== s) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error("The call ended.");
      }
      s.stream = stream;
      s.micTrack = stream.getAudioTracks()[0];
      s.camTrack = stream.getVideoTracks()[0] ?? null;
      updatePreview(s);
      refresh();
    },
    [refresh],
  );

  const createPeer = useCallback(
    (s, userId) => {
      s.peers.get(userId)?.pc.close();
      const pc = new RTCPeerConnection({
        iceServers: latest.current.iceServers,
      });
      const peer = { pc, stream: new MediaStream(), connected: false };
      s.peers.set(userId, peer);

      pc.onicecandidate = ({ candidate }) => {
        if (candidate && session.current === s) {
          request("call:ice-candidate", {
            callId: s.callId,
            to: userId,
            candidate: candidate.toJSON(),
          }).catch(() => {});
        }
      };
      pc.ontrack = ({ track }) => {
        // A new object, so the video element notices the added track.
        peer.stream = new MediaStream([...peer.stream.getTracks(), track]);
        refresh();
      };
      pc.onconnectionstatechange = () => {
        peer.connected = pc.connectionState === "connected";
        if (peer.connected) s.startedAt ??= Date.now();
        if (pc.connectionState === "failed") {
          notice("Couldn't connect to someone. Their network may block calls.");
        }
        refresh();
      };
      return peer;
    },
    [notice, refresh],
  );

  const flushCandidates = async (s, userId) => {
    const peer = s.peers.get(userId);
    for (const candidate of s.early.get(userId) ?? []) {
      await peer.pc.addIceCandidate(candidate).catch(() => {});
    }
    s.early.delete(userId);
  };

  const offerTo = useCallback(
    async (s, userId) => {
      const { pc } = createPeer(s, userId);
      const options = { direction: "sendrecv", streams: [s.stream] };
      pc.addTransceiver(s.micTrack, options);
      pc.addTransceiver(videoTrack(s) ?? "video", options);
      await pc.setLocalDescription();
      await request("call:offer", {
        callId: s.callId,
        to: userId,
        sdp: pc.localDescription.toJSON(),
      });
    },
    [createPeer],
  );

  // Tell the others how our microphone and camera are set.
  const announce = useCallback((s) => {
    const events = [
      s.camTrack ? "call:camera-on" : "call:camera-off",
      s.muted && "call:mute",
      s.screenTrack && "call:screen-share-start",
    ].filter(Boolean);
    for (const event of events) {
      request(event, { callId: s.callId }).catch(() => {});
    }
  }, []);

  const join = useCallback(
    async (s) => {
      s.phase = "connecting";
      refresh();
      if (!s.micTrack) await attachMedia(s);
      const response = await request("call:accept", { callId: s.callId });
      if (session.current !== s) return;
      s.phase = "active";
      refresh();
      await Promise.all(response.peers.map((id) => offerTo(s, id)));
      announce(s);
    },
    [announce, attachMedia, offerTo, refresh],
  );

  const start = useCallback(
    async (conversationId, video) => {
      if (session.current) return notice("You're already in a call.");
      const s = newSession({
        phase: "outgoing",
        conversationId,
        video,
        from: me.id,
      });
      session.current = s;
      refresh();
      try {
        // Ask for the microphone before ringing anyone.
        await attachMedia(s);
        const response = await request("call:initiate", {
          conversationId,
          video,
        });
        if (session.current !== s) {
          if (response.callId) {
            request("call:end", { callId: response.callId }).catch(() => {});
          }
          return;
        }
        if (response.busy) {
          cleanup();
          return notice("They're on another call.");
        }
        s.callId = response.callId;
        if (response.join) {
          s.video = response.video;
          await join(s); // a group call is already running
        }
        refresh();
      } catch (error) {
        if (session.current === s) {
          hangUp();
          notice(error.message);
        }
      }
    },
    [attachMedia, cleanup, hangUp, join, me.id, notice, refresh],
  );

  const accept = useCallback(async () => {
    const s = session.current;
    if (s?.phase !== "incoming") return;
    try {
      await join(s);
    } catch (error) {
      if (session.current === s) {
        hangUp();
        notice(error.message);
      }
    }
  }, [hangUp, join, notice]);

  const toggleMute = useCallback(() => {
    const s = session.current;
    if (!s?.micTrack) return;
    s.muted = !s.muted;
    s.micTrack.enabled = !s.muted;
    request(s.muted ? "call:mute" : "call:unmute", { callId: s.callId }).catch(
      () => {},
    );
    refresh();
  }, [refresh]);

  const sendVideo = async (s) => {
    for (const { pc } of s.peers.values()) {
      const channel = pc
        .getTransceivers()
        .find((t) => t.receiver.track.kind === "video");
      await channel?.sender.replaceTrack(videoTrack(s));
    }
  };

  const toggleCamera = useCallback(async () => {
    const s = session.current;
    if (!s) return;
    if (s.camTrack) {
      s.camTrack.stop();
      s.camTrack = null;
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
        });
        s.camTrack = stream.getVideoTracks()[0];
      } catch {
        return notice("Couldn't turn on the camera.");
      }
    }
    updatePreview(s);
    await sendVideo(s);
    if (s.callId) {
      request(s.camTrack ? "call:camera-on" : "call:camera-off", {
        callId: s.callId,
      }).catch(() => {});
    }
    refresh();
  }, [notice, refresh]);

  const toggleShare = useCallback(async () => {
    const s = session.current;
    if (!s?.callId) return;
    const stop = async () => {
      s.screenTrack?.stop();
      s.screenTrack = null;
      updatePreview(s);
      await sendVideo(s);
      request("call:screen-share-stop", { callId: s.callId }).catch(() => {});
      refresh();
    };
    if (s.screenTrack) return stop();

    if (!navigator.mediaDevices?.getDisplayMedia) {
      return notice("This device can't share its screen.");
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
    } catch {
      return; // cancelled
    }
    s.screenTrack = stream.getVideoTracks()[0];
    s.screenTrack.onended = () => session.current === s && stop(); // browser bar
    updatePreview(s);
    await sendVideo(s);
    request("call:screen-share-start", { callId: s.callId }).catch(() => {});
    refresh();
  }, [notice, refresh]);

  useEffect(() => {
    const socket = connectSocket();
    const current = (callId) =>
      session.current?.callId === callId ? session.current : null;

    const handlers = {
      "call:incoming": ({ callId, conversationId, video, from }) => {
        if (session.current) return;
        session.current = newSession({
          phase: "incoming",
          callId,
          conversationId,
          video,
          from,
        });
        refresh();
      },
      "call:accept": ({ callId, userId }) => {
        const s = current(callId);
        if (!s) return;
        if (userId === me.id) {
          if (s.phase === "incoming") cleanup(); // answered on another device
          return;
        }
        s.phase = "active";
        announce(s);
        refresh();
      },
      "call:reject": ({ callId, userId }) => {
        if (userId === me.id && current(callId)?.phase === "incoming") {
          cleanup();
        }
      },
      "call:end": ({ callId, ended, outcome, userId }) => {
        const s = current(callId);
        if (!s) return;
        if (ended) {
          if (s.from === me.id && outcome === "declined") {
            notice("Call declined.");
          } else if (s.from === me.id && outcome === "missed") {
            notice("No answer.");
          }
          return cleanup();
        }
        s.peers.get(userId)?.pc.close();
        s.peers.delete(userId);
        s.states.delete(userId);
        refresh();
      },
      "call:missed": ({ callId }) => {
        if (current(callId)?.phase === "incoming") cleanup();
      },
      "call:offer": async ({ callId, from, sdp }) => {
        const s = current(callId);
        if (!s) return;
        try {
          const { pc } = createPeer(s, from);
          await pc.setRemoteDescription(sdp);
          for (const channel of pc.getTransceivers()) {
            const kind = channel.receiver.track.kind;
            channel.direction = "sendrecv";
            await channel.sender.replaceTrack(
              kind === "audio" ? s.micTrack : videoTrack(s),
            );
            channel.sender.setStreams?.(s.stream);
          }
          await pc.setLocalDescription();
          await request("call:answer", {
            callId,
            to: from,
            sdp: pc.localDescription.toJSON(),
          });
          await flushCandidates(s, from);
          refresh();
        } catch (error) {
          console.error("Couldn't answer a call connection:", error);
        }
      },
      "call:answer": async ({ callId, from, sdp }) => {
        const s = current(callId);
        const peer = s?.peers.get(from);
        if (!peer) return;
        try {
          await peer.pc.setRemoteDescription(sdp);
          await flushCandidates(s, from);
        } catch (error) {
          console.error("Couldn't complete a call connection:", error);
        }
      },
      "call:ice-candidate": ({ callId, from, candidate }) => {
        const s = current(callId);
        if (!s) return;
        const peer = s.peers.get(from);
        if (peer?.pc.remoteDescription) {
          peer.pc.addIceCandidate(candidate).catch(() => {});
        } else {
          s.early.set(from, [...(s.early.get(from) ?? []), candidate]);
        }
      },
      // The server drops us from calls when the connection goes.
      disconnect: () => {
        const s = session.current;
        if (!s) return;
        if (s.phase !== "incoming") notice("The call ended: connection lost.");
        cleanup();
      },
    };
    for (const [event, change] of Object.entries(STATE_CHANGES)) {
      handlers[event] = ({ callId, userId }) => {
        const s = current(callId);
        if (!s) return;
        s.states.set(userId, { ...s.states.get(userId), ...change });
        refresh();
      };
    }

    const entries = Object.entries(handlers);
    entries.forEach(([event, handler]) => socket.on(event, handler));
    return () => {
      entries.forEach(([event, handler]) => socket.off(event, handler));
    };
  }, [me.id, announce, cleanup, createPeer, notice, refresh]);

  // Leaving the chat screen hangs up.
  useEffect(() => hangUp, [hangUp]);

  const controls = useMemo(
    () => ({ start, accept, hangUp, toggleMute, toggleCamera, toggleShare }),
    [start, accept, hangUp, toggleMute, toggleCamera, toggleShare],
  );

  return { call, ...controls };
}
