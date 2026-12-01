import { io, Socket } from "socket.io-client";
import { fetchGameToken } from "./tabSession";

const GAME_SERVER_URL = process.env.NEXT_PUBLIC_GAME_SERVER_URL || "http://localhost:4000";

let socket: Socket | null = null;
let currentToken: string | null = null;

/**
 * Shared socket for the whole tab. The auth callback runs on every
 * (re)connection: the first connect uses the token we were given, later
 * reconnects fetch a fresh one so an expired JWT never strands the player.
 */
export function getGameSocket(token: string): Socket {
  currentToken = token;
  if (socket) {
    if (!socket.connected && !socket.active) socket.connect();
    return socket;
  }
  socket = io(GAME_SERVER_URL, {
    transports: ["websocket"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 5000,
    timeout: 20000,
    auth: (cb) => {
      const useToken = currentToken;
      if (useToken) {
        currentToken = null; // one-shot; next reconnect refreshes
        cb({ token: useToken });
        return;
      }
      fetchGameToken()
        .then((res) => (res.ok ? res.json() : Promise.reject()))
        .then((data) => cb({ token: data.token }))
        .catch(() => cb({ token: "" }));
    },
  });
  return socket;
}

export function disconnectGameSocket() {
  socket?.disconnect();
  socket = null;
  currentToken = null;
}
