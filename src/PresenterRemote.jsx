import { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  Award,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  CircleHelp,
  Crown,
  LockKeyhole,
  MonitorPlay,
  RefreshCw,
  Smartphone,
  Users,
  Wifi,
  WifiOff,
  Music2,
  Volume2,
  VolumeX,
  Drum,
  PartyPopper,
  Trophy,
  LogOut,
} from "lucide-react";
import "./presenter-remote.css";

const PRESENTER_SESSION_KEY = "mizuki.bienestarAwards.presenterSession.v1";
const DEFAULT_CEREMONY_SETTINGS = {
  awardsName: "Bienestar Awards",
  organization: "",
  tagline: "Una noche para celebrar lo mejor.",
  primaryColor: "#D8B66D",
  secondaryColor: "#F2D99B",
  backgroundColor: "#11100D",
  logoUrl: "",
};

function readPresenterSession() {
  try { return window.localStorage.getItem(PRESENTER_SESSION_KEY) || ""; }
  catch { return ""; }
}

function savePresenterSession(token) {
  try {
    if (token) window.localStorage.setItem(PRESENTER_SESSION_KEY, token);
  } catch { /* Si el almacenamiento está bloqueado, la sesión seguirá activa mientras viva la página. */ }
}

function clearPresenterSession() {
  try { window.localStorage.removeItem(PRESENTER_SESSION_KEY); }
  catch { /* No se puede limpiar el almacenamiento en este navegador. */ }
}

function getNomineeCategoryIds(nominee) {
  if (Array.isArray(nominee?.categoryIds)) return nominee.categoryIds.map(String);
  return nominee?.categoryId != null ? [String(nominee.categoryId)] : [];
}

function nomineeBelongsToCategory(nominee, categoryId) {
  return getNomineeCategoryIds(nominee).includes(String(categoryId));
}

function PresenterRemote() {
  const socketRef = useRef(null);
  const queryPin = new URLSearchParams(window.location.search).get("pin") || "";
  const [pin, setPin] = useState(queryPin);
  const [connectionStatus, setConnectionStatus] = useState("connecting");
  const [authenticated, setAuthenticated] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [authError, setAuthError] = useState("");
  const [remoteState, setRemoteState] = useState(null);
  const [voteSummary, setVoteSummary] = useState(null);
  const [commandStatus, setCommandStatus] = useState("");
  const [selectedWinnerId, setSelectedWinnerId] = useState("");
  const [audioDraft, setAudioDraft] = useState({ musicVolume: 38, effectsVolume: 82, muted: false });
  const ceremonySettings = remoteState?.ceremonySettings || DEFAULT_CEREMONY_SETTINGS;
  const remoteThemeStyle = {
    "--ba-remote-gold": ceremonySettings.primaryColor || DEFAULT_CEREMONY_SETTINGS.primaryColor,
    "--ba-remote-gold-bright": ceremonySettings.secondaryColor || DEFAULT_CEREMONY_SETTINGS.secondaryColor,
    "--ba-remote-background": ceremonySettings.backgroundColor || DEFAULT_CEREMONY_SETTINGS.backgroundColor,
  };

  const socketUrl = `${window.location.protocol}//${window.location.hostname}:3001`;
  useEffect(() => {
    const socket = io(socketUrl, {
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 700,
      reconnectionDelayMax: 5000,
      timeout: 10000,
    });

    socketRef.current = socket;

    const applyAuthResult = (result) => {
      if (result?.success) {
        if (result.sessionToken) savePresenterSession(result.sessionToken);
        setAuthenticated(true);
        setAuthChecking(false);
        setAuthError("");
        // El PIN nunca queda expuesto en la URL después de autenticar.
        try {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete("pin");
          window.history.replaceState({}, "", cleanUrl.toString());
        } catch { /* La sesión ya quedó guardada aunque history no esté disponible. */ }
      } else {
        if (readPresenterSession()) clearPresenterSession();
        setAuthenticated(false);
        setAuthChecking(false);
        setAuthError(result?.message || "La sesión necesita validarse nuevamente.");
      }
    };

    const authenticateWithPin = (pinValue) => {
      if (!pinValue) {
        setAuthChecking(false);
        return;
      }
      setAuthChecking(true);
      socket.emit("presenter:authenticate", { pin: pinValue }, applyAuthResult);
    };

    socket.on("connect", () => {
      setConnectionStatus("connected");
      const savedSessionToken = readPresenterSession();
      if (savedSessionToken) {
        setAuthChecking(true);
        socket.emit("presenter:resume", { sessionToken: savedSessionToken }, (result) => {
          if (result?.success) {
            applyAuthResult(result);
          } else {
            clearPresenterSession();
            if (queryPin) authenticateWithPin(queryPin);
            else applyAuthResult(result);
          }
        });
      } else if (queryPin) {
        authenticateWithPin(queryPin);
      } else {
        setAuthChecking(false);
      }
    });

    socket.on("disconnect", () => setConnectionStatus("disconnected"));
    socket.on("connect_error", () => setConnectionStatus("disconnected"));
    socket.on("presenter:state", (state) => {
      setRemoteState((previous) => ({
        ...(previous || {}),
        ...state,
        categories: Array.isArray(state?.categories)
          ? state.categories
          : previous?.categories || [],
        nominees: Array.isArray(state?.nominees)
          ? state.nominees
          : previous?.nominees || [],
      }));
      if (state?.voteSummary) setVoteSummary(state.voteSummary);
    });
    socket.on("presenter:votes", (summary) => setVoteSummary(summary));
    socket.on("presenter:audio-config", (audioConfig) => {
      setRemoteState((previous) => ({ ...(previous || {}), audioConfig }));
    });
    socket.on("presenter:auth-result", applyAuthResult);

    const handleVisibilityOrNetwork = () => {
      if (document.visibilityState === "visible" && !socket.connected) socket.connect();
    };
    const handleOnline = () => {
      if (!socket.connected) socket.connect();
    };
    document.addEventListener("visibilitychange", handleVisibilityOrNetwork);
    window.addEventListener("online", handleOnline);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityOrNetwork);
      window.removeEventListener("online", handleOnline);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [socketUrl, queryPin]);


  const currentCategory = useMemo(() => {
    if (!remoteState) return null;
    return remoteState.categories?.find(
      (category) => category.id === remoteState.categoryId
    ) || remoteState.categories?.[remoteState.categoryIndex] || null;
  }, [remoteState]);

  const categoryNominees = useMemo(() => {
    if (!remoteState || !currentCategory) return [];
    return (remoteState.nominees || []).filter(
      (nominee) => nomineeBelongsToCategory(nominee, currentCategory.id)
    );
  }, [remoteState, currentCategory]);

  const allCategories = remoteState?.categories || [];
  const allNominees = remoteState?.nominees || [];

  useEffect(() => {
    const settings = remoteState?.audioConfig?.settings;
    if (!settings) return;
    setAudioDraft({
      musicVolume: Math.round((settings.musicVolume ?? 0.38) * 100),
      effectsVolume: Math.round((settings.effectsVolume ?? 0.82) * 100),
      muted: Boolean(settings.muted),
    });
  }, [
    remoteState?.audioConfig?.settings?.musicVolume,
    remoteState?.audioConfig?.settings?.effectsVolume,
    remoteState?.audioConfig?.settings?.muted,
  ]);

  useEffect(() => {
    if (remoteState?.confirmedWinnerId) {
      setSelectedWinnerId(String(remoteState.confirmedWinnerId));
      return;
    }

    const suggested = voteSummary
      && String(voteSummary.categoryId) === String(remoteState?.categoryId)
      ? voteSummary.suggestedWinnerId
      : "";

    if (suggested) {
      setSelectedWinnerId(String(suggested));
      return;
    }

    if (categoryNominees.length > 0 && !categoryNominees.some(
      (nominee) => String(nominee.id) === String(selectedWinnerId)
    )) {
      setSelectedWinnerId(String(categoryNominees[0].id));
    }
  }, [
    remoteState?.categoryId,
    remoteState?.confirmedWinnerId,
    voteSummary?.categoryId,
    voteSummary?.suggestedWinnerId,
    categoryNominees,
  ]);

  const currentVoteSummary = voteSummary
    && String(voteSummary.categoryId) === String(remoteState?.categoryId)
    ? voteSummary
    : null;
  const voteCountsById = new Map(
    (currentVoteSummary?.nominees || []).map((nominee) => [String(nominee.id), nominee.count || 0])
  );
  const isWinnerConfirmed = Boolean(remoteState?.confirmedWinnerId);

  const authenticate = () => {
    setAuthError("");
    if (!pin.trim()) {
      setAuthError("Escribe la clave que aparece en el panel de la computadora.");
      return;
    }
    setAuthChecking(true);
    socketRef.current?.emit("presenter:authenticate", { pin: pin.trim() }, (result) => {
      if (result?.success) {
        if (result.sessionToken) savePresenterSession(result.sessionToken);
        setAuthenticated(true);
        setAuthError("");
        setAuthChecking(false);
      } else {
        setAuthenticated(false);
        setAuthError(result?.message || "Clave incorrecta.");
        setAuthChecking(false);
      }
    });
  };

  const logoutPresenter = () => {
    socketRef.current?.emit("presenter:logout", {}, () => {
      clearPresenterSession();
      setAuthenticated(false);
      setPin("");
      setRemoteState(null);
      setVoteSummary(null);
      setCommandStatus("");
    });
  };

  const sendCommand = (action, payload = {}) => {
    if (!socketRef.current?.connected || !authenticated) return;
    setCommandStatus("Enviando comando…");
    socketRef.current.emit("presenter:command", { action, payload }, (result) => {
      if (result?.success) {
        setCommandStatus("Control sincronizado");
      } else {
        setCommandStatus(result?.message || "No se pudo enviar el comando.");
      }
    });
  };

  const sceneLabels = {
    welcome: "Bienvenida",
    category: "Presentación de categoría",
    nominees: "Presentación de nominados",
    voting: "Votación abierta",
    votingClosed: "Votación cerrada",
    winnerCountdown: "Cuenta regresiva",
    winnerReveal: "Revelación del ganador",
    finished: "Ceremonia finalizada",
  };

  const nextLabel = (() => {
    if (!remoteState) return "Siguiente";
    if (!remoteState.ceremony) return "Esperando ceremonia";
    if (remoteState.scene === "nominees" && remoteState.visibleNomineeCount < categoryNominees.length) {
      return `Mostrar nominado ${remoteState.visibleNomineeCount + 1} de ${categoryNominees.length}`;
    }
    if (remoteState.scene === "nominees") return "Abrir votación";
    if (remoteState.scene === "voting") return "Votación en curso";
    if (remoteState.scene === "winnerReveal") return "Siguiente categoría";
    if (remoteState.scene === "finished") return "Volver al inicio";
    if (remoteState.scene === "winnerCountdown") return "En cuenta regresiva…";
    if (remoteState.scene === "votingClosed") {
      if (categoryNominees.length === 0) return "Saltar categoría";
      return isWinnerConfirmed ? "Revelar ganador" : "Confirma al ganador";
    }
    return "Siguiente escena";
  })();

  const canGoNext = Boolean(remoteState?.ceremony)
    && !["voting", "winnerCountdown"].includes(remoteState?.scene)
    && (remoteState?.scene !== "votingClosed" || isWinnerConfirmed || categoryNominees.length === 0);
  const canGoBack = Boolean(remoteState?.ceremony)
    && !["welcome", "voting", "votingClosed", "winnerCountdown", "winnerReveal"].includes(remoteState?.scene);

  if (connectionStatus !== "connected") {
    return (
      <main className="ba-remote-shell" style={remoteThemeStyle}>
        <section className="ba-remote-status-card">
          <div className="ba-remote-brand-mark"><Award size={28} /></div>
          <span className="ba-remote-kicker">AWARD SIMULATOR</span>
          <h1>Conectando con la ceremonia</h1>
          <p>Comprueba que tu teléfono y la computadora estén conectados a la misma red Wi-Fi y que el servidor local esté encendido.</p>
          <div className="ba-remote-connection"><WifiOff size={17} /> Servidor no disponible</div>
          <button className="ba-remote-secondary-button" onClick={() => window.location.reload()}>
            <RefreshCw size={16} /> Reintentar conexión
          </button>
          <footer>© Mizuki Software 2026</footer>
        </section>
      </main>
    );
  }

  if (authChecking) {
    return (
      <main className="ba-remote-shell" style={remoteThemeStyle}>
        <section className="ba-remote-status-card">
          <div className="ba-remote-brand-mark"><RefreshCw size={27} /></div>
          <span className="ba-remote-kicker">AWARD SIMULATOR</span>
          <h1>Restaurando tu sesión</h1>
          <p>Estamos recuperando el acceso privado del presentador. No necesitas introducir la clave de nuevo.</p>
          <div className="ba-remote-connection"><Wifi size={16} /> Verificando sesión segura…</div>
          <footer>© Mizuki Software 2026</footer>
        </section>
      </main>
    );
  }

  if (!authenticated) {
    return (
      <main className="ba-remote-shell" style={remoteThemeStyle}>
        <section className="ba-remote-login-card">
          <div className="ba-remote-brand-mark"><LockKeyhole size={28} /></div>
          <span className="ba-remote-kicker">ACCESO PRIVADO</span>
          <h1>Control del presentador</h1>
          <p>Introduce la clave de seis dígitos que aparece en el panel de administración. Este teléfono recordará tu sesión para reconectarse después de bloquear la pantalla.</p>
          <label htmlFor="presenter-pin">Clave de acceso</label>
          <input
            id="presenter-pin"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="000000"
          />
          {authError && <p className="ba-remote-error">{authError}</p>}
          <button className="ba-remote-primary-button" onClick={authenticate}>
            Entrar al control <ArrowRight size={17} />
          </button>
          <div className="ba-remote-connection"><Wifi size={16} /> Servidor local conectado</div>
          <footer>© Mizuki Software 2026</footer>
        </section>
      </main>
    );
  }

  return (
    <main className="ba-remote-shell ba-remote-dashboard" style={remoteThemeStyle}>
      <header className="ba-remote-header">
        <div className="ba-remote-header-brand">
          <div className="ba-remote-brand-mark">
            {ceremonySettings.logoUrl ? <img className="ba-remote-event-logo" src={ceremonySettings.logoUrl} alt="" /> : <Award size={23} />}
          </div>
          <div>
            <span>{ceremonySettings.awardsName}</span>
            <small>{ceremonySettings.organization || "CONTROL DEL PRESENTADOR"}</small>
          </div>
        </div>
        <div className="ba-remote-header-actions">
          <div className={`ba-remote-live ${remoteState?.hostConnected ? "online" : "offline"}`}>
            <span /> {remoteState?.hostConnected ? "PC conectada" : "PC desconectada"}
          </div>
          <button type="button" className="ba-remote-logout-button" onClick={logoutPresenter} title="Cerrar sesión de este teléfono">
            <LogOut size={15} /> Salir
          </button>
        </div>
      </header>

      <section className="ba-remote-welcome-strip">
        <div>
          <span className="ba-remote-kicker">CABINA DE PRODUCCIÓN</span>
          <h1>La ceremonia, en tus manos.</h1>
          <p>Tu pantalla es privada. El público no verá estos controles ni los resultados.</p>
          <div className="ba-remote-session-note"><CheckCircle2 size={14} /> Sesión recordada en este teléfono: se restaurará al volver de un bloqueo o desconexión.</div>
        </div>
        <Smartphone size={33} />
      </section>

      {!remoteState?.ceremony && (
        <section className="ba-remote-wait-card">
          <MonitorPlay size={28} />
          <div>
            <h2>Programa listo para revisar</h2>
            <p>Antes de iniciar, puedes consultar las categorías y todos sus nominados desde este teléfono. Cuando comience la ceremonia, aquí también verás la escena y el temporizador.</p>
          </div>
        </section>
      )}

      {remoteState?.ceremony && (
        <section className="ba-remote-summary-grid">
          <article className="ba-remote-summary-card">
            <span>ESCENA ACTUAL</span>
            <strong>{sceneLabels[remoteState.scene] || "En preparación"}</strong>
          </article>
          <article className="ba-remote-summary-card">
            <span>CATEGORÍA</span>
            <strong>{currentCategory?.name || "—"}</strong>
          </article>
          <article className="ba-remote-summary-card ba-remote-timer-card">
            <span>TIEMPO RESTANTE</span>
            <strong>{remoteState.scene === "voting" ? `${String(remoteState.seconds ?? 0).padStart(2, "0")} s` : "—"}</strong>
          </article>
        </section>
      )}

      {allCategories.length === 0 ? (
        <section className="ba-remote-wait-card">
          <Users size={28} />
          <div>
            <h2>Esperando categorías y nominados</h2>
            <p>Abre el Dashboard en la computadora y comprueba que las categorías y los nominados estén registrados. La información aparecerá aquí automáticamente.</p>
          </div>
        </section>
      ) : (
        <>
          <section className="ba-remote-panel">
            <div className="ba-remote-panel-heading">
              <div>
                <span className="ba-remote-kicker">PROGRAMA</span>
                <h2>Categorías de la ceremonia</h2>
              </div>
              <span className="ba-remote-count">{allCategories.length} categorías</span>
            </div>
            <div className="ba-remote-category-list">
              {allCategories.map((category, index) => {
                const isCurrent = Boolean(remoteState?.ceremony) && index === remoteState.categoryIndex;
                const count = allNominees.filter((item) => nomineeBelongsToCategory(item, category.id)).length;
                return (
                  <div className={`ba-remote-category-row ${isCurrent ? "current" : ""}`} key={category.id}>
                    <span className="ba-remote-category-number">{String(index + 1).padStart(2, "0")}</span>
                    <div>
                      <strong>{category.name}</strong>
                      <small>{count} {count === 1 ? "nominado" : "nominados"}</small>
                    </div>
                    {isCurrent && <span className="ba-remote-current-tag">EN ESCENA</span>}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="ba-remote-panel">
            <div className="ba-remote-panel-heading">
              <div>
                <span className="ba-remote-kicker">VISTA PRIVADA</span>
                <h2>{remoteState?.ceremony ? "Nominados de la categoría actual" : "Nominados de la primera categoría"}</h2>
                <p className="ba-remote-section-subtitle">{currentCategory?.name || "Categoría pendiente"}</p>
              </div>
              <span className="ba-remote-count">{remoteState?.visibleNomineeCount || 0} / {categoryNominees.length} presentados</span>
            </div>
            {categoryNominees.length ? (
              <div className="ba-remote-nominee-list">
                {categoryNominees.map((nominee, index) => {
                  const isRevealed = index < (remoteState?.visibleNomineeCount || 0);
                  const isWinner = remoteState?.scene === "winnerReveal" && String(remoteState?.previewWinnerId) === String(nominee.id);
                  return (
                    <article className={`ba-remote-nominee-row ${isRevealed ? "revealed" : "pending"} ${isWinner ? "winner" : ""}`} key={nominee.id}>
                      <div className="ba-remote-nominee-photo">
                        {nominee.photo ? <img src={nominee.photo} alt={nominee.name} /> : <Users size={21} />}
                      </div>
                      <div className="ba-remote-nominee-info">
                        <strong>{nominee.name}</strong>
                        <small>{nominee.description || "Sin descripción"}</small>
                      </div>
                      <span className="ba-remote-nominee-status">{isWinner ? <><Crown size={15} /> GANADOR</> : isRevealed ? <><CheckCircle2 size={15} /> PRESENTADO</> : "PENDIENTE"}</span>
                    </article>
                  );
                })}
              </div>
            ) : (
              <p className="ba-remote-empty">Esta categoría todavía no tiene nominados.</p>
            )}
          </section>

          <section className="ba-remote-panel ba-remote-directory-panel">
            <div className="ba-remote-panel-heading">
              <div>
                <span className="ba-remote-kicker">PROGRAMA COMPLETO</span>
                <h2>Directorio de nominados</h2>
              </div>
              <span className="ba-remote-count">{allNominees.length} participantes</span>
            </div>
            <div className="ba-remote-directory-list">
              {allCategories.map((category, index) => {
                const nomineesForCategory = allNominees.filter(
                  (nominee) => nomineeBelongsToCategory(nominee, category.id)
                );
                const isSelectedCategory = category.id === currentCategory?.id;
                const isCurrentCategory = Boolean(remoteState?.ceremony) && isSelectedCategory;

                return (
                  <details
                    className={`ba-remote-directory-category ${isCurrentCategory ? "current" : ""}`}
                    key={category.id}
                    open={isSelectedCategory ? true : undefined}
                  >
                    <summary>
                      <span className="ba-remote-directory-number">{String(index + 1).padStart(2, "0")}</span>
                      <span className="ba-remote-directory-title">
                        <strong>{category.name}</strong>
                        <small>{nomineesForCategory.length} {nomineesForCategory.length === 1 ? "nominado" : "nominados"}</small>
                      </span>
                      {isCurrentCategory && <span className="ba-remote-current-tag">ACTUAL</span>}
                      {!remoteState?.ceremony && isSelectedCategory && <span className="ba-remote-current-tag">PREPARADA</span>}
                    </summary>
                    {nomineesForCategory.length > 0 ? (
                      <div className="ba-remote-directory-nominees">
                        {nomineesForCategory.map((nominee) => (
                          <div className="ba-remote-directory-row" key={nominee.id}>
                            <div className="ba-remote-directory-photo">
                              {nominee.photo ? <img src={nominee.photo} alt={nominee.name} /> : <Users size={17} />}
                            </div>
                            <div className="ba-remote-directory-person">
                              <strong>{nominee.name}</strong>
                              {nominee.description && <small>{nominee.description}</small>}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="ba-remote-empty ba-remote-directory-empty">Todavía no hay nominados en esta categoría.</p>
                    )}
                  </details>
                );
              })}
            </div>
          </section>
        </>
      )}

      {remoteState?.ceremony && remoteState.scene === "voting" && (
        <section className="ba-remote-votes-note">
          <div className="ba-remote-note-icon"><CircleHelp size={20} /></div>
          <div>
            <strong>Votación abierta al público</strong>
            <p>El conteo es privado. Cuando el contador llegue a cero, podrás revisar los resultados y confirmar a la persona ganadora.</p>
          </div>
        </section>
      )}

      {remoteState?.ceremony && ["voting", "votingClosed", "winnerCountdown", "winnerReveal"].includes(remoteState.scene) && (
        <section className="ba-remote-panel ba-remote-live-votes-panel">
          <div className="ba-remote-panel-heading">
            <div>
              <span className="ba-remote-kicker">RESULTADOS PRIVADOS</span>
              <h2>{remoteState.scene === "voting" ? "Votación en directo" : "Conteo final"}</h2>
            </div>
            <span className="ba-remote-vote-total"><BarChart3 size={15} /> {currentVoteSummary?.totalVotes || 0} votos</span>
          </div>
          <p className="ba-remote-private-note">Solo tú puedes ver estos resultados. No aparecen en la pantalla pública ni en los teléfonos del público.</p>
          {(currentVoteSummary?.nominees || categoryNominees).map((nominee) => {
            const count = voteCountsById.get(String(nominee.id)) || 0;
            const total = currentVoteSummary?.totalVotes || 0;
            const percentage = total > 0 ? Math.round((count / total) * 100) : 0;
            const isLeader = count > 0 && currentVoteSummary?.leaders?.includes(String(nominee.id));
            return (
              <div className="ba-remote-vote-row" key={nominee.id}>
                <div className="ba-remote-vote-row-top">
                  <span>{nominee.name}</span>
                  <strong>{count} <small>votos</small></strong>
                </div>
                <div className="ba-remote-vote-track"><span style={{ width: `${percentage}%` }} /></div>
                <div className="ba-remote-vote-row-bottom">
                  <small>{percentage}%</small>
                  {isLeader && <b>{currentVoteSummary?.isTie ? "EMPATE EN PRIMER LUGAR" : "LÍDER ACTUAL"}</b>}
                </div>
              </div>
            );
          })}
          {remoteState.scene === "voting" && <p className="ba-remote-private-note">El público puede votar mientras el contador esté activo. Esta pantalla no comparte el conteo.</p>}
        </section>
      )}

      {remoteState?.ceremony && remoteState.scene === "votingClosed" && categoryNominees.length > 0 && (
        <section className="ba-remote-panel ba-remote-winner-panel">
          <div>
            <span className="ba-remote-kicker">CONFIRMACIÓN DEL PRESENTADOR</span>
            <h2>{isWinnerConfirmed ? "Ganador confirmado" : "Confirma el resultado"}</h2>
            <p className="ba-remote-section-subtitle">
              {currentVoteSummary?.totalVotes
                ? "Selecciona a la persona que será anunciada en la ceremonia. Si hay empate, podrás decidir manualmente."
                : "No se recibieron votos. Puedes seleccionar manualmente al ganador."}
            </p>
          </div>
          <select
            value={selectedWinnerId || String(categoryNominees[0].id)}
            disabled={isWinnerConfirmed}
            onChange={(event) => setSelectedWinnerId(event.target.value)}
          >
            {categoryNominees.map((nominee) => {
              const count = voteCountsById.get(String(nominee.id)) || 0;
              return <option key={nominee.id} value={String(nominee.id)}>{nominee.name} — {count} votos</option>;
            })}
          </select>
          {isWinnerConfirmed ? (
            <div className="ba-remote-confirmed-winner"><CheckCircle2 size={18} /> Listo. Pulsa “Revelar ganador” para iniciar la cuenta regresiva.</div>
          ) : (
            <button
              className="ba-remote-primary-button"
              disabled={!selectedWinnerId}
              onClick={() => sendCommand("confirmWinner", { winnerId: selectedWinnerId })}
            >
              Confirmar ganador <Crown size={17} />
            </button>
          )}
        </section>
      )}

      <section className="ba-remote-panel ba-remote-audio-panel">
        <div className="ba-remote-panel-heading">
          <div>
            <span className="ba-remote-kicker">CABINA DE SONIDO</span>
            <h2>Controles de audio</h2>
          </div>
          <Music2 size={21} />
        </div>
        <p className="ba-remote-private-note">El sonido se reproduce en la computadora conectada al proyector. Ajusta los niveles desde este teléfono.</p>
        <label className="ba-remote-audio-range">
          <span><strong>Música</strong><b>{audioDraft.musicVolume}%</b></span>
          <input type="range" min="0" max="100" value={audioDraft.musicVolume} onChange={(event) => setAudioDraft((previous) => ({ ...previous, musicVolume: Number(event.target.value) }))} />
        </label>
        <label className="ba-remote-audio-range">
          <span><strong>Efectos</strong><b>{audioDraft.effectsVolume}%</b></span>
          <input type="range" min="0" max="100" value={audioDraft.effectsVolume} onChange={(event) => setAudioDraft((previous) => ({ ...previous, effectsVolume: Number(event.target.value) }))} />
        </label>
        <div className="ba-remote-audio-actions">
          <button className="ba-remote-secondary-button" onClick={() => setAudioDraft((previous) => ({ ...previous, muted: !previous.muted }))}>
            {audioDraft.muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
            {audioDraft.muted ? "Silenciado" : "Silenciar"}
          </button>
          <button className="ba-remote-primary-button" onClick={() => sendCommand("audioSettings", { musicVolume: audioDraft.musicVolume / 100, effectsVolume: audioDraft.effectsVolume / 100, muted: audioDraft.muted })}>
            Guardar audio <Volume2 size={17} />
          </button>
        </div>
        <div className="ba-remote-audio-tests">
          <button className="ba-remote-secondary-button" disabled={!remoteState?.audioConfig?.assets?.ceremony} onClick={() => sendCommand("audioTest", { key: "ceremony" })}><Music2 size={16} /> Probar música general</button>
          <button className="ba-remote-secondary-button" disabled={!remoteState?.audioConfig?.assets?.voting} onClick={() => sendCommand("audioTest", { key: "voting" })}><Music2 size={16} /> Probar suspenso</button>
          <button className="ba-remote-secondary-button" disabled={!remoteState?.audioConfig?.assets?.drumroll} onClick={() => sendCommand("audioTest", { key: "drumroll" })}><Drum size={16} /> Probar redobles</button>
          <button className="ba-remote-secondary-button" disabled={!remoteState?.audioConfig?.assets?.victory} onClick={() => sendCommand("audioTest", { key: "victory" })}><Trophy size={16} /> Probar victoria</button>
          <button className="ba-remote-secondary-button" disabled={!remoteState?.audioConfig?.assets?.applause} onClick={() => sendCommand("audioTest", { key: "applause" })}><PartyPopper size={16} /> Probar aplausos</button>
          <button className="ba-remote-secondary-button" disabled={!remoteState?.audioConfig?.assets?.whistles} onClick={() => sendCommand("audioTest", { key: "whistles" })}><Volume2 size={16} /> Probar silbidos</button>
        </div>
        <div className="ba-remote-audio-track-status">
          <span>{remoteState?.audioConfig?.assets?.ceremony ? "Música general lista" : "Falta música general"}</span>
          <span>{remoteState?.audioConfig?.assets?.voting ? "Música de suspenso lista" : "Falta música de suspenso"}</span>
          <span>{remoteState?.audioConfig?.assets?.victory ? "Música de victoria lista" : "Falta música de victoria"}</span>
        </div>
      </section>

      <div className="ba-remote-command-bar">
        <button
          className="ba-remote-secondary-button"
          disabled={!canGoBack}
          onClick={() => sendCommand("previous")}
        >
          <ArrowLeft size={19} /> Anterior
        </button>
        <button
          className="ba-remote-primary-button"
          disabled={!canGoNext}
          onClick={() => sendCommand("next")}
        >
          {nextLabel} <ArrowRight size={19} />
        </button>
      </div>
      {commandStatus && <p className="ba-remote-command-status">{commandStatus}</p>}
      <footer className="ba-remote-footer">AWARD SIMULATOR · © Mizuki Software 2026 · Control privado</footer>
    </main>
  );
}

export default PresenterRemote;
