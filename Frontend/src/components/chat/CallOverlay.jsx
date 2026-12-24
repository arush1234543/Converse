import { useEffect, useRef, useState } from "react";
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  MonitorUp,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
} from "lucide-react";
import { duration, titleOf } from "../../chat/format.js";
import { gsap, reducedMotion, useGSAP } from "../../lib/motion.js";
import { startRinging } from "../../lib/ringtone.js";
import Avatar from "./Avatar.jsx";

// Plays a stream on a video or audio element.
const Media = ({ stream, as: Element = "video", ...props }) => {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <Element ref={ref} autoPlay playsInline {...props} />;
};

const useSeconds = (since) => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!since) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  return since ? Math.max(0, Math.floor((now - since) / 1000)) : 0;
};

const Control = ({ label, icon: Icon, onClick, active, strong, big, wide }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    title={label}
    className={`grid cursor-pointer place-items-center rounded-full border transition active:scale-95 ${big ? "size-16" : wide ? "h-12 w-20" : "size-12"} ${strong || active ? "border-accent bg-accent text-on-accent" : "border-line bg-surface text-ink hover:bg-raised"}`}
  >
    <Icon className={big ? "size-6" : "size-5"} />
  </button>
);

const Incoming = ({ call, caller, title, onAccept, onDecline }) => {
  const ref = useRef(null);
  useEffect(() => startRinging(), []);
  useGSAP(
    () => {
      if (!reducedMotion()) {
        gsap.from(ref.current, { y: -40, autoAlpha: 0, duration: 0.45, ease: "back.out(1.6)" });
      }
    },
    { scope: ref },
  );
  const Icon = call.video ? Video : Phone;
  return (
    <div
      ref={ref}
      role="alertdialog"
      aria-label={`Incoming call from ${caller}`}
      className="fixed inset-x-3 top-3 z-50 mx-auto flex max-w-sm flex-col items-center gap-4 rounded-4xl border border-line bg-surface p-6 text-center shadow-2xl"
    >
      <span className="animate-ring rounded-full">
        <Avatar id={call.from} name={caller} size="size-20" />
      </span>
      <div>
        <p className="font-display text-xl font-semibold">{caller}</p>
        <p className="text-sm text-muted">
          Incoming {call.video ? "video" : "voice"} call{title !== caller && ` in ${title}`}
        </p>
      </div>
      <div className="flex gap-10">
        <Control label="Decline" icon={PhoneOff} onClick={onDecline} big />
        <Control label="Accept" icon={Icon} onClick={onAccept} strong big />
      </div>
    </div>
  );
};

const Tile = ({ stream, showVideo, name, id, muted, sharing, mirror }) => (
  <div className="relative grid min-h-0 place-items-center overflow-hidden rounded-3xl border border-line bg-raised">
    {showVideo && stream ? (
      <Media
        stream={stream}
        muted
        className={`absolute inset-0 size-full ${sharing ? "object-contain" : "object-cover"} ${mirror ? "-scale-x-100" : ""}`}
      />
    ) : (
      <Avatar id={id} name={name} size="size-20" />
    )}
    <span className="absolute bottom-2 left-2 flex max-w-[90%] items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-xs font-semibold text-white">
      {muted && <MicOff aria-label="Muted" className="size-3" />}
      {sharing && <MonitorUp aria-label="Sharing screen" className="size-3" />}
      <span className="truncate">{name}</span>
    </span>
  </div>
);

const CallOverlay = ({ call, me, conversation, controls, canShare }) => {
  const [minimized, setMinimized] = useState(false);
  const seconds = useSeconds(call.startedAt);

  const people = Object.fromEntries((conversation?.participants ?? []).map((p) => [p.id, p]));
  const nameOf = (id) => people[id]?.displayName ?? "Someone";
  const title = conversation ? titleOf(conversation, me.id) : "Call";

  if (call.phase === "incoming") {
    return (
      <Incoming
        call={call}
        caller={nameOf(call.from)}
        title={title}
        onAccept={controls.accept}
        onDecline={controls.hangUp}
      />
    );
  }

  const status = call.startedAt
    ? duration(seconds)
    : call.phase === "outgoing"
      ? "Ringing…"
      : "Connecting…";

  // Sound plays from here, so it carries on while the call is minimised.
  const audio = call.peers.map((peer) => (
    <Media key={peer.id} as="audio" stream={peer.stream} />
  ));

  if (minimized) {
    return (
      <>
        {audio}
        <div className="fixed left-1/2 top-2 z-50 flex -translate-x-1/2 animate-message-in items-center gap-2 rounded-full border border-line bg-surface py-1 pl-4 pr-1 shadow-2xl">
          <span className="size-2 shrink-0 animate-pulse rounded-full bg-ink" />
          <span className="max-w-32 truncate text-sm font-semibold">{title}</span>
          <span className="text-xs tabular-nums text-muted">{status}</span>
          <Control label={call.muted ? "Unmute" : "Mute"} icon={call.muted ? MicOff : Mic} onClick={controls.toggleMute} active={call.muted} />
          <Control label="Return to call" icon={Maximize2} onClick={() => setMinimized(false)} />
          <Control label="Hang up" icon={PhoneOff} onClick={controls.hangUp} strong />
        </div>
      </>
    );
  }

  const solo = call.peers.length === 0;
  const self = (
    <Tile
      id={me.id}
      name="You"
      stream={call.preview}
      showVideo={call.cameraOn || call.sharing}
      muted={call.muted}
      sharing={call.sharing}
      mirror={!call.sharing}
    />
  );
  const otherId = conversation?.participants.find((p) => p.id !== me.id)?.id;

  return (
    <div role="dialog" aria-label={`Call with ${title}`} className="fixed inset-0 z-40 flex flex-col bg-page p-3 sm:p-5">
      {audio}
      <header className="flex items-center gap-3 pb-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-lg font-semibold">{title}</p>
          <p role="status" className="text-sm tabular-nums text-muted">{status}</p>
        </div>
        <Control label="Minimise call" icon={Minimize2} onClick={() => setMinimized(true)} />
      </header>

      <div className="relative min-h-0 flex-1">
        {solo ? (
          <div className="dotted grid h-full place-content-center justify-items-center gap-5 rounded-3xl">
            <span className="animate-ring rounded-full">
              <Avatar id={otherId} name={title} group={conversation?.type === "group"} size="size-28" />
            </span>
          </div>
        ) : (
          <div className={`grid h-full auto-rows-fr gap-2 ${call.peers.length === 1 ? "grid-cols-1" : "grid-cols-2"} ${call.peers.length > 3 ? "lg:grid-cols-3" : ""}`}>
            {call.peers.map((peer) => (
              <Tile
                key={peer.id}
                id={peer.id}
                name={nameOf(peer.id)}
                stream={peer.stream}
                showVideo={peer.camera || peer.sharing}
                muted={peer.muted}
                sharing={peer.sharing}
              />
            ))}
            {call.peers.length > 1 && self}
          </div>
        )}
        {(call.peers.length === 1 || (solo && (call.cameraOn || call.sharing))) && (
          <div className="absolute bottom-3 right-3 grid aspect-video w-36 shadow-2xl sm:w-60">{self}</div>
        )}
      </div>

      <footer className="flex justify-center gap-3 pt-4">
        <Control label={call.muted ? "Unmute" : "Mute"} icon={call.muted ? MicOff : Mic} onClick={controls.toggleMute} active={call.muted} />
        <Control label={call.cameraOn ? "Turn camera off" : "Turn camera on"} icon={call.cameraOn ? Video : VideoOff} onClick={controls.toggleCamera} active={!call.cameraOn} />
        {canShare && (
          <Control
            label={call.sharing ? "Stop sharing" : "Share screen"}
            icon={call.sharing ? MonitorOff : MonitorUp}
            onClick={controls.toggleShare}
            active={call.sharing}
          />
        )}
        <Control label="Hang up" icon={PhoneOff} onClick={controls.hangUp} strong wide />
      </footer>
    </div>
  );
};

export default CallOverlay;
