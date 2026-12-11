import { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { Award, CheckCircle2, Clock3, LockKeyhole, Radio, ShieldCheck, Users, Wifi, WifiOff } from "lucide-react";
import "./audience-voting.css";

const VOTER_STORAGE_KEY = "bienestar-awards-voter-id-v1";
const DEFAULT_CEREMONY_SETTINGS = {
  awardsName: "Bienestar Awards",
  organization: "",
  tagline: "Una noche para celebrar lo mejor.",
  primaryColor: "#D8B66D",
  secondaryColor: "#F2D99B",
  backgroundColor: "#11100D",
  logoUrl: "",
};

function createVoterId() {
  try {
    const existing = window.localStorage.getItem(VOTER_STORAGE_KEY);
    if (existing && existing.length >= 12) return existing;

    const randomPart = Array.from({ length: 4 }, () =>
      Math.random().toString(36).slice(2, 10)
    ).join("");
    const voterId = `ba-${Date.now().toString(36)}-${randomPart}`;
    window.localStorage.setItem(VOTER_STORAGE_KEY, voterId);
    return voterId;
  } catch (error) {
    // Si el navegador bloquea localStorage, se conserva una identidad temporal
    // mientras esta pestaña permanezca abierta.
    return `ba-temporary-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
}

function AudienceVoting() {
  const socketRef = useRef(null);
  const voterIdRef = useRef(createVoterId());
  const [connectionStatus, setConnectionStatus] = useState("connecting");
  const [joinStatus, setJoinStatus] = useState("joining");
  const [audienceState, setAudienceState] = useState(null);
  const [selectedNomineeId, setSelectedNomineeId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const ceremonySettings = audienceState?.ceremonySettings || DEFAULT_CEREMONY_SETTINGS;
  const audienceThemeStyle = {
    "--ba-audience-gold": ceremonySettings.primaryColor || DEFAULT_CEREMONY_SETTINGS.primaryColor,
    "--ba-audience-gold-bright": ceremonySettings.secondaryColor || DEFAULT_CEREMONY_SETTINGS.secondaryColor,
    "--ba-audience-background": ceremonySettings.backgroundColor || DEFAULT_CEREMONY_SETTINGS.backgroundColor,
  };

  const socketUrl = `${window.location.protocol}//${window.location.hostname}:3001`;

  useEffect(() => {
    const socket = io(socketUrl, {
      reconnection: true,
      reconnectionAttempts: Infinity,
      timeout: 5000,
    });

    socketRef.current = socket;

    const joinAudience = () => {
      setJoinStatus("joining");
      socket.emit("audience:join", { voterId: voterIdRef.current }, (result) => {
        if (result?.success) {
          setJoinStatus("joined");
          setMessage("");
        } else {
          setJoinStatus("error");
          setMessage(result?.message || "No se pudo conectar para votar.");
        }
      });
    };

    socket.on("connect", () => {
      setConnectionStatus("connected");
      joinAudience();
    });
    socket.on("disconnect", () => {
      setConnectionStatus("disconnected");
      setJoinStatus("joining");
    });
    socket.on("connect_error", () => setConnectionStatus("disconnected"));

    socket.on("audience:state", (nextState) => {
      setAudienceState((previous) => ({
        ...(previous || {}),
        ...nextState,
        nominees: Array.isArray(nextState?.nominees)
          ? nextState.nominees
          : previous?.nominees || [],
      }));
      if (nextState?.hasVoted) {
        setSelectedNomineeId("");
        setSubmitting(false);
        setMessage("");
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [socketUrl]);

  useEffect(() => {
    setSelectedNomineeId("");
    setMessage("");
  }, [audienceState?.categoryId]);

  const submitVote = () => {
    if (!selectedNomineeId || submitting || audienceState?.hasVoted) return;
    setSubmitting(true);
    setMessage("");

    socketRef.current?.emit("audience:vote", { nomineeId: selectedNomineeId }, (result) => {
      setSubmitting(false);
      if (result?.success) {
        setMessage("Tu voto quedó registrado. ¡Gracias por participar!");
        setAudienceState((previous) => previous ? { ...previous, hasVoted: true } : previous);
        setSelectedNomineeId("");
      } else {
        setMessage(result?.message || "No se pudo registrar el voto.");
        if (result?.code === "ALREADY_VOTED") {
          setAudienceState((previous) => previous ? { ...previous, hasVoted: true } : previous);
        }
      }
    });
  };

  const activeNominees = useMemo(
    () => audienceState?.nominees || [],
    [audienceState?.nominees]
  );

  if (connectionStatus !== "connected" || joinStatus !== "joined") {
    return (
      <main className="ba-audience-shell" style={audienceThemeStyle}>
        <section className="ba-audience-card ba-audience-status-card">
          <div className="ba-audience-mark"><Award size={30} /></div>
          <span className="ba-audience-kicker">{ceremonySettings.awardsName}</span>
          <h1>{connectionStatus === "connected" ? "Preparando tu acceso" : "Conectando con la ceremonia"}</h1>
          <p>Comprueba que estés conectado a la misma red Wi-Fi del evento. No necesitas instalar ninguna aplicación.</p>
          <div className={`ba-audience-connection ${connectionStatus === "connected" ? "online" : "offline"}`}>
            {connectionStatus === "connected" ? <Wifi size={17} /> : <WifiOff size={17} />}
            {connectionStatus === "connected" ? "Servidor local conectado" : "Esperando conexión"}
          </div>
          {message && <p className="ba-audience-message error">{message}</p>}
          <footer>© Mizuki Software 2026</footer>
        </section>
      </main>
    );
  }

  if (!audienceState?.ceremony) {
    return (
      <main className="ba-audience-shell" style={audienceThemeStyle}>
        <section className="ba-audience-card ba-audience-status-card">
          <div className="ba-audience-mark"><Award size={30} /></div>
          <span className="ba-audience-kicker">{ceremonySettings.awardsName}</span>
          <h1>¡Bienvenido!</h1>
          <p>Ya estás conectado. La votación aparecerá aquí cuando comience la ceremonia.</p>
          <div className="ba-audience-wait-indicator"><Radio size={17} /> Conectado y en espera</div>
          <footer>© Mizuki Software 2026</footer>
        </section>
      </main>
    );
  }

  const votingIsOpen = Boolean(audienceState.votingOpen);
  const hasVoted = Boolean(audienceState.hasVoted);
  const isVotingScene = audienceState.scene === "voting";
  const isClosedScene = audienceState.scene === "votingClosed";

  return (
    <main className="ba-audience-shell" style={audienceThemeStyle}>
      <header className="ba-audience-header">
        <div className="ba-audience-header-brand">
          <div className="ba-audience-mark small">
            {ceremonySettings.logoUrl ? <img className="ba-audience-event-logo" src={ceremonySettings.logoUrl} alt="" /> : <Award size={21} />}
          </div>
          <div>
            <span>{ceremonySettings.awardsName}</span>
            <small>{ceremonySettings.organization || "VOTACIÓN DEL PÚBLICO"}</small>
          </div>
        </div>
        <span className="ba-audience-live-dot"><i /> EN LÍNEA</span>
      </header>

      <section className="ba-audience-heading">
        <span className="ba-audience-kicker">{votingIsOpen ? "TU VOZ CUENTA" : "GRACIAS POR ACOMPAÑARNOS"}</span>
        <h1>{audienceState.categoryName || ceremonySettings.awardsName}</h1>
        <p>
          {votingIsOpen
            ? "Elige a una persona nominada y confirma tu voto."
            : hasVoted
              ? "Tu voto ya fue registrado. Espera la siguiente categoría."
              : isClosedScene
                ? "La votación terminó. Tu teléfono permanecerá listo para la siguiente categoría."
                : "Tu teléfono está conectado. La siguiente votación aparecerá aquí automáticamente."}
        </p>
      </section>

      {votingIsOpen && !hasVoted && (
        <>
          <section className="ba-audience-timer">
            <Clock3 size={17} />
            <strong>{String(audienceState.seconds ?? 0).padStart(2, "0")} s</strong>
            <span>TIEMPO PARA VOTAR</span>
          </section>

          <section className="ba-audience-nominees">
            <div className="ba-audience-section-title">
              <span>SELECCIONA A TU FAVORITO</span>
              <small>{activeNominees.length} {activeNominees.length === 1 ? "nominado" : "nominados"}</small>
            </div>
            <div className="ba-audience-grid">
              {activeNominees.map((nominee) => {
                const selected = String(selectedNomineeId) === String(nominee.id);
                return (
                  <button
                    type="button"
                    key={nominee.id}
                    className={`ba-audience-nominee-card ${selected ? "selected" : ""}`}
                    aria-pressed={selected}
                    onClick={() => setSelectedNomineeId(String(nominee.id))}
                  >
                    <div className="ba-audience-nominee-photo">
                      {nominee.photo
                        ? <img src={nominee.photo} alt={nominee.name} />
                        : <Users size={34} />}
                      {selected && <span className="ba-audience-selected-check"><CheckCircle2 size={22} /></span>}
                    </div>
                    <strong>{nominee.name}</strong>
                    <small>{selected ? "SELECCIONADO" : "Toca para seleccionar"}</small>
                  </button>
                );
              })}
            </div>
          </section>

          <button
            type="button"
            className="ba-audience-submit"
            disabled={!selectedNomineeId || submitting}
            onClick={submitVote}
          >
            {submitting ? "ENVIANDO VOTO…" : "ENVIAR MI VOTO"}
            <CheckCircle2 size={19} />
          </button>
          <p className="ba-audience-one-vote"><ShieldCheck size={14} /> Un voto por teléfono en cada categoría.</p>
          {message && <p className="ba-audience-message error">{message}</p>}
        </>
      )}

      {hasVoted && (
        <section className="ba-audience-card ba-audience-confirmation">
          <div className="ba-audience-confirm-icon"><CheckCircle2 size={36} /></div>
          <span className="ba-audience-kicker">VOTO REGISTRADO</span>
          <h2>¡Muchas gracias!</h2>
          <p>Tu voto para <strong>{audienceState.categoryName}</strong> ya quedó guardado. No necesitas hacer nada más por ahora.</p>
          <div className="ba-audience-wait-indicator"><Clock3 size={17} /> Esperando la siguiente categoría</div>
        </section>
      )}

      {!votingIsOpen && !hasVoted && (
        <section className="ba-audience-card ba-audience-waiting">
          <div className="ba-audience-wait-icon"><LockKeyhole size={29} /></div>
          <span className="ba-audience-kicker">VOTACIÓN NO DISPONIBLE</span>
          <h2>{isVotingScene || isClosedScene ? "Votación cerrada" : "Mantente conectado"}</h2>
          <p>{isVotingScene || isClosedScene ? "Esta categoría ya cerró sus votaciones. Espera a que aparezca la siguiente." : "Cuando se abra la votación, verás aquí las fotografías y nombres de las personas nominadas."}</p>
          <div className="ba-audience-wait-indicator"><Clock3 size={17} /> En espera de la presentación</div>
        </section>
      )}

      {message && hasVoted && <p className="ba-audience-message success">{message}</p>}
      <footer className="ba-audience-footer">© Mizuki Software 2026</footer>
    </main>
  );
}

export default AudienceVoting;
