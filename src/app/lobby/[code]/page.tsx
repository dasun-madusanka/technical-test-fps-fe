"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Socket } from "socket.io-client";
import { getGameSocket } from "@/lib/gameSocket";
import { fetchGameToken } from "@/lib/tabSession";
import { Badge, Button, LinkButton, Panel, Spinner } from "@/app/components/ui/ui";

interface LobbyPlayer {
  id: string;
  username: string;
  ready: boolean;
  isHost?: boolean;
}

interface ChatMsg {
  username: string;
  message: string;
  timestamp: number;
}

export default function LobbyPage() {
  const params = useParams<{ code: string }>();
  const code = (params.code ?? "").toUpperCase();
  const router = useRouter();
  const socketRef = useRef<Socket | null>(null);
  const navigatingToMatch = useRef(false);
  const chatEnd = useRef<HTMLDivElement>(null);

  const [myUserId, setMyUserId] = useState<string | null>(null);
  const [players, setPlayers] = useState<LobbyPlayer[]>([]);
  const [hostId, setHostId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [connecting, setConnecting] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    (async () => {
      const [tokenRes, invRes] = await Promise.all([fetchGameToken(), fetch("/api/loadout/inventory")]);
      if (!tokenRes.ok) {
        setError("Couldn't get a game session. Please refresh.");
        return;
      }
      const { token, userId } = await tokenRes.json();
      const inv = invRes.ok ? await invRes.json() : null;
      const inventory = inv
        ? [inv.primary?.key, inv.secondary?.key, inv.melee?.key].map((key: string | undefined) => ({ key: key ?? "" }))
        : undefined;
      if (cancelled) return;
      setMyUserId(userId);

      const socket = getGameSocket(token);
      socketRef.current = socket;

      const onPlayers = (data: { players?: LobbyPlayer[]; hostId?: string | null }) => {
        setConnecting(false);
        if (data.players) setPlayers(data.players);
        if (data.hostId !== undefined) setHostId(data.hostId);
      };
      const onRoomError = (data: { message: string; soft?: boolean }) => {
        setConnecting(false);
        if (data.soft) {
          setNotice(data.message);
          setTimeout(() => setNotice(""), 3000);
        } else setError(data.message);
      };
      const onChat = (msg: ChatMsg) => setMessages((prev) => [...prev.slice(-80), msg]);
      const onMatchFound = () => {
        navigatingToMatch.current = true;
        router.push(`/match/${code}`);
      };

      socket.on("room:playerJoined", onPlayers);
      socket.on("room:playerLeft", onPlayers);
      socket.on("room:error", onRoomError);
      socket.on("room:chatMessage", onChat);
      socket.on("match:found", onMatchFound);

      const join = () => socket.emit("room:join", { roomCode: code, inventory });
      if (socket.connected) join();
      socket.on("connect", join); // also re-join after a reconnect

      cleanup = () => {
        socket.off("room:playerJoined", onPlayers);
        socket.off("room:playerLeft", onPlayers);
        socket.off("room:error", onRoomError);
        socket.off("room:chatMessage", onChat);
        socket.off("match:found", onMatchFound);
        socket.off("connect", join);
      };
    })();

    return () => {
      cancelled = true;
      cleanup?.();
      if (!navigatingToMatch.current) socketRef.current?.emit("room:leave");
    };
  }, [code, router]);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);

  const me = players.find((p) => p.id === myUserId);
  const isHost = hostId === myUserId;
  const allReady = players.length >= 2 && players.every((p) => p.ready || p.id === hostId);
  const inviteLink = typeof window !== "undefined" ? `${window.location.origin}/lobby/${code}` : "";

  const sendChat = () => {
    const msg = chatInput.trim();
    if (!msg) return;
    socketRef.current?.emit("room:chat", { message: msg });
    setChatInput("");
  };

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked */
    }
  };

  if (error) {
    return (
      <Panel accent className="max-w-lg mx-auto p-8 text-center ui-page-in">
        <div className="ui-eyebrow !text-red-400">Lobby unavailable</div>
        <h1 className="ui-display text-white text-3xl mt-1 mb-3">{error}</h1>
        <p className="text-white/60 text-sm mb-6">Check the code, or ask your friend to send a fresh invite.</p>
        <LinkButton href="/" variant="primary">
          Back to menu
        </LinkButton>
      </Panel>
    );
  }

  return (
    <div className="space-y-6 ui-stagger">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="ui-eyebrow">Private lobby · 1v1 duel · first to 10</div>
          <h1 className="ui-display text-white text-4xl md:text-5xl">
            ROOM <span className="text-[#ffc02e] tracking-[0.2em]">{code}</span>
          </h1>
        </div>
        <div className="flex gap-2">
          <Button onClick={copyInvite}>{copied ? "✓ Link copied" : "Copy invite link"}</Button>
          <LinkButton href="/" variant="danger">
            Leave
          </LinkButton>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-6">
        <Panel className="p-6 md:p-8 flex flex-col">
          {connecting ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-4 py-16">
              <Spinner />
              <span className="ui-font tracking-[0.3em] text-white/60">JOINING ROOM</span>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 md:gap-8">
                <Slot player={players[0]} me={myUserId} hostId={hostId} />
                <span className="ui-display text-3xl text-white/40">VS</span>
                <Slot player={players[1]} me={myUserId} hostId={hostId} />
              </div>

              <div className="mt-8 flex flex-col items-center gap-3">
                {players.length < 2 ? (
                  <p className="ui-font tracking-[0.25em] text-white/60 animate-pulse">WAITING FOR AN OPPONENT…</p>
                ) : isHost ? (
                  <Button variant="primary" size="lg" className="min-w-[260px]" onClick={() => socketRef.current?.emit("room:start")}>
                    {allReady ? "▶ Start match" : "Start anyway"}
                  </Button>
                ) : (
                  <Button
                    variant={me?.ready ? "secondary" : "primary"}
                    size="lg"
                    className="min-w-[260px]"
                    onClick={() => socketRef.current?.emit("room:ready", { ready: !me?.ready })}
                  >
                    {me?.ready ? "✓ Ready — waiting for host" : "I'm ready"}
                  </Button>
                )}
                {notice && <p className="text-red-400 text-xs font-mono">{notice}</p>}
                <p className="text-white/40 text-xs font-mono text-center">
                  Share the code <b className="text-white/70">{code}</b> — friends can join from the main menu, even as guests.
                </p>
              </div>
            </>
          )}
        </Panel>

        <Panel className="flex flex-col h-[420px]">
          <div className="ui-eyebrow px-4 pt-4 pb-3 border-b border-white/10">Lobby chat</div>
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-1.5 text-sm">
            {messages.length === 0 && <p className="text-white/35 font-mono text-xs">Say hi 👋</p>}
            {messages.map((m, i) => (
              <div key={i} className="break-words">
                <span className="ui-font text-[#ffc02e]">{m.username}</span>
                <span className="text-white/40">: </span>
                <span className="text-white/85">{m.message}</span>
              </div>
            ))}
            <div ref={chatEnd} />
          </div>
          <form
            className="flex gap-2 p-3 border-t border-white/10"
            onSubmit={(e) => {
              e.preventDefault();
              sendChat();
            }}
          >
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              maxLength={200}
              placeholder="Type a message"
              className="ui-input flex-1 !py-2"
            />
            <Button type="submit" size="sm" variant="primary">
              Send
            </Button>
          </form>
        </Panel>
      </div>
    </div>
  );
}

function Slot({ player, me, hostId }: { player?: LobbyPlayer; me: string | null; hostId: string | null }) {
  if (!player) {
    return (
      <div className="ui-panel p-6 text-center opacity-60">
        <div className="w-20 h-20 mx-auto mb-3 ui-skeleton" />
        <div className="ui-font tracking-[0.3em] text-white/40 text-sm">OPEN SLOT</div>
      </div>
    );
  }
  const isHost = player.id === hostId;
  return (
    <div className={`ui-panel p-6 text-center ${player.id === me ? "ui-panel-accent" : ""}`}>
      <div
        className="ui-display w-20 h-20 mx-auto flex items-center justify-center text-3xl text-black mb-3"
        style={{ background: isHost ? "#ffc02e" : "#5fd4ff", clipPath: "polygon(25% 0,100% 0,100% 75%,75% 100%,0 100%,0 25%)" }}
      >
        {player.username.slice(0, 1).toUpperCase()}
      </div>
      <div className="text-white truncate">{player.username}</div>
      <div className="flex justify-center gap-1 mt-2 flex-wrap">
        {isHost && <Badge>HOST</Badge>}
        {player.id === me && <Badge color="#9fdcff">YOU</Badge>}
        {!isHost && <Badge color={player.ready ? "#4dff7c" : "#8a96a3"}>{player.ready ? "READY" : "NOT READY"}</Badge>}
      </div>
    </div>
  );
}
