
import { useEffect, useRef, useState } from "react";
import confetti from "canvas-confetti";
import { io } from "socket.io-client";
import { QRCodeSVG } from "qrcode.react";
import PresenterRemote from "./PresenterRemote";
import AudienceVoting from "./AudienceVoting";
import AudioSettings from "./AudioSettings";
import CeremonyIdentitySettings from "./CeremonyIdentitySettings";
import {
  Award,
  LayoutDashboard,
  Tags,
  Users,
  Vote,
  Settings,
  Play,
  Trophy,
  CalendarDays,
  Sparkles,
  MonitorPlay,
  ChevronRight,
  X,
  Plus,
  Pencil,
  Trash2,
  Save,
  ArrowLeft,
  Tag,
  Wifi,
  Lock,
  Crown,
  ArrowRight,
  ShieldCheck,
  Volume2,
  AudioLines
} from "lucide-react";

import "./index.css";
import "./presentation.css";

// Compatibilidad: acepta registros antiguos con categoryId y nuevos con categoryIds.
function getNomineeCategoryIds(nominee) {
  if (Array.isArray(nominee?.categoryIds)) {
    return nominee.categoryIds.map((id) => String(id));
  }
  return nominee?.categoryId != null ? [String(nominee.categoryId)] : [];
}

function nomineeBelongsToCategory(nominee, categoryId) {
  return getNomineeCategoryIds(nominee).includes(String(categoryId));
}

const DEFAULT_AUDIO_CONFIG = {
  assets: { ceremony: null, voting: null, victory: null, victorySongs: [], drumroll: null, applause: null, whistles: null },
  settings: { musicVolume: 0.38, effectsVolume: 0.82, masterVolume: 1.0, muted: false },
};

const DEFAULT_CEREMONY_SETTINGS = {
  awardsName: "Bienestar Awards",
  organization: "",
  tagline: "Una noche para celebrar lo mejor.",
  primaryColor: "#D8B66D",
  secondaryColor: "#F2D99B",
  backgroundColor: "#11100D",
  logoUrl: "",
};

function fadeAudioPlayer(player, targetVolume, duration = 220, onComplete) {
  if (player.__fadeTimer) window.clearInterval(player.__fadeTimer);
  const startVolume = Number(player.volume) || 0;
  const steps = Math.max(1, Math.ceil(duration / 25));
  let step = 0;
  player.__fadeTimer = window.setInterval(() => {
    step += 1;
    const progress = Math.min(1, step / steps);
    player.volume = Math.max(0, Math.min(1, startVolume + (targetVolume - startVolume) * progress));
    if (progress >= 1) {
      window.clearInterval(player.__fadeTimer);
      player.__fadeTimer = null;
      if (typeof onComplete === "function") onComplete();
    }
  }, 25);
}

function MainApp() {
  const [activePage, setActivePage] = useState("dashboard");
  const [ceremony, setCeremony] = useState(false);
  const [ceremonySessionId, setCeremonySessionId] = useState("");

  // Lista de categorías
  const [categories, setCategories] = useState([]);
  // Lista de nominaciones
const [nominees, setNominees] = useState([]);

// Datos del formulario de nominados
const [nomineeName, setNomineeName] = useState("");
const [nomineeDescription, setNomineeDescription] = useState("");
const [nomineeCategoryIds, setNomineeCategoryIds] = useState([]);
const [nomineePhoto, setNomineePhoto] = useState("");

// Control del formulario de nominados
const [showNomineeForm, setShowNomineeForm] = useState(false);
const [editingNomineeId, setEditingNomineeId] = useState(null);

// Filtro de categoría
const [filterCategory, setFilterCategory] = useState("all");

  // Estado del modo presentación
  const [presentationScene, setPresentationScene] = useState("welcome");
  const [presentationCategoryIndex, setPresentationCategoryIndex] = useState(0);
  const [presentationSeconds, setPresentationSeconds] = useState(0);
  const [visibleNomineeCount, setVisibleNomineeCount] = useState(0);
  const [previewWinnerId, setPreviewWinnerId] = useState("");
  const [confirmedWinnerId, setConfirmedWinnerId] = useState("");
  const confettiCanvasRef = useRef(null);
  const socketRef = useRef(null);
  const presentationCategoryIdRef = useRef(null);
  const presenterCommandHandlersRef = useRef({});
  const [serverStatus, setServerStatus] = useState("disconnected");
  const [serverInfo, setServerInfo] = useState(null);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [databaseSaveStatus, setDatabaseSaveStatus] = useState("loading");
  const [audioConfig, setAudioConfig] = useState(DEFAULT_AUDIO_CONFIG);
  const [audioBusyKey, setAudioBusyKey] = useState("");
  const [audioStatusMessage, setAudioStatusMessage] = useState("");
  const [audioPreviewUrl, setAudioPreviewUrl] = useState("");
  const [ceremonySettings, setCeremonySettings] = useState(DEFAULT_CEREMONY_SETTINGS);
  const [ceremonySettingsStatus, setCeremonySettingsStatus] = useState("");
  const [audioNeedsInteraction, setAudioNeedsInteraction] = useState(false);
  const audioPlayersRef = useRef({});
  const audioPreviewRef = useRef(null);
  const lastVictorySongRef = useRef("");

  // Datos del formulario
  const [categoryName, setCategoryName] = useState("");
  const [categoryDescription, setCategoryDescription] = useState("");

  // Control del formulario y edición
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);

  const navigation = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "categories", label: "Categorías", icon: Tags },
    { id: "nominees", label: "Nominados", icon: Users },
    { id: "voting", label: "Votaciones", icon: Vote },
    { id: "audio", label: "Audio", icon: AudioLines },
    { id: "settings", label: "Configuración", icon: Settings },
  ];

  const startCeremony = async () => {
    if (!dataLoaded) {
      window.alert("Espera a que el servidor local cargue las categorías y nominados guardados.");
      return;
    }

    if (categories.length === 0) {
      window.alert("Primero crea al menos una categoría para iniciar la presentación.");
      return;
    }

    setAudioNeedsInteraction(false);
    try {
      await document.documentElement.requestFullscreen();
    } catch (error) {
      console.log("No se pudo activar pantalla completa:", error);
    }

    setCeremonySessionId(`${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
    setPresentationCategoryIndex(0);
    setPresentationSeconds(0);
    setVisibleNomineeCount(0);
    setPreviewWinnerId("");
    setConfirmedWinnerId("");
    setPresentationScene("welcome");
    setCeremony(true);
  };

  const closeCeremony = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch (error) {
      console.log("No se pudo salir de pantalla completa:", error);
    }
    setCeremony(false);
    setPresentationScene("welcome");
  };

  // Limpia el formulario
  const resetForm = () => {
    setCategoryName("");
    setCategoryDescription("");
    setEditingId(null);
    setShowForm(false);
  };

  // Crea o actualiza una categoría
  const saveCategory = (event) => {
    event.preventDefault();

    if (!categoryName.trim()) {
      return;
    }

    if (editingId !== null) {
      setCategories((previous) =>
        previous.map((category) =>
          category.id === editingId
            ? {
                ...category,
                name: categoryName.trim(),
                description: categoryDescription.trim(),
              }
            : category
        )
      );
    } else {
      const newCategory = {
        id: Date.now(),
        name: categoryName.trim(),
        description: categoryDescription.trim(),
      };

      setCategories((previous) => [...previous, newCategory]);
    }

    resetForm();
  };

  // Carga una categoría en el formulario para editarla
  const editCategory = (category) => {
    setCategoryName(category.name);
    setCategoryDescription(category.description);
    setEditingId(category.id);
    setShowForm(true);
  };

  // Elimina una categoría
  const deleteCategory = (id) => {
    const confirmed = window.confirm(
      "¿Estás seguro de que deseas eliminar esta categoría y sus nominaciones?"
    );

    if (confirmed) {
      setCategories((previous) =>
        previous.filter((category) => category.id !== id)
      );

      setNominees((previous) => previous
        .map((nominee) => {
          const remainingCategoryIds = getNomineeCategoryIds(nominee)
            .filter((categoryId) => categoryId !== String(id));
          const updatedNominee = { ...nominee, categoryIds: remainingCategoryIds };
          delete updatedNominee.categoryId;
          return updatedNominee;
        })
        .filter((nominee) => nominee.categoryIds.length > 0)
      );
    }
  };
// Limpia el formulario de nominados
const resetNomineeForm = () => {
  setNomineeName("");
  setNomineeDescription("");
  setNomineeCategoryIds([]);
  setNomineePhoto("");
  setEditingNomineeId(null);
  setShowNomineeForm(false);
};

// Carga una fotografía desde la computadora
const handlePhotoChange = (event) => {
  const file = event.target.files[0];

  if (!file) return;

  if (!file.type.startsWith("image/")) {
    alert("Selecciona un archivo de imagen válido.");
    event.target.value = "";
    return;
  }

  if (file.size > 2 * 1024 * 1024) {
    alert("La fotografía debe pesar menos de 2 MB.");
    event.target.value = "";
    return;
  }

  const reader = new FileReader();

  reader.onloadend = () => {
    setNomineePhoto(reader.result);
  };

  reader.readAsDataURL(file);
};

// Crea o actualiza una nominación
const toggleNomineeCategory = (categoryId) => {
  const selectedId = String(categoryId);
  setNomineeCategoryIds((previous) => previous.includes(selectedId)
    ? previous.filter((id) => id !== selectedId)
    : [...previous, selectedId]
  );
};

// Crea o actualiza una persona y la asocia con una o varias categorías.
const saveNominee = (event) => {
  event.preventDefault();

  if (!nomineeName.trim()) return;
  if (nomineeCategoryIds.length === 0) {
    window.alert("Selecciona al menos una categoría para este nominado.");
    return;
  }

  const selectedCategoryIds = nomineeCategoryIds.map(Number);

  if (editingNomineeId !== null) {
    setNominees((previous) => previous.map((nominee) => {
      if (nominee.id !== editingNomineeId) return nominee;

      const updatedNominee = {
        ...nominee,
        name: nomineeName.trim(),
        description: nomineeDescription.trim(),
        categoryIds: selectedCategoryIds,
        photo: nomineePhoto,
      };
      delete updatedNominee.categoryId;
      return updatedNominee;
    }));
  } else {
    const newNominee = {
      id: Date.now(),
      name: nomineeName.trim(),
      description: nomineeDescription.trim(),
      categoryIds: selectedCategoryIds,
      photo: nomineePhoto,
    };

    setNominees((previous) => [...previous, newNominee]);
  }

  resetNomineeForm();
};

// Carga los datos de una persona para editarla, incluyendo todas sus categorías.
const editNominee = (nominee) => {
  setNomineeName(nominee.name);
  setNomineeDescription(nominee.description);
  setNomineeCategoryIds(getNomineeCategoryIds(nominee));
  setNomineePhoto(nominee.photo || "");
  setEditingNomineeId(nominee.id);
  setShowNomineeForm(true);
};

// Elimina una nominación
const deleteNominee = (id) => {
  const confirmed = window.confirm(
    "¿Deseas eliminar esta nominación?"
  );

  if (confirmed) {
    setNominees((previous) =>
      previous.filter((nominee) => nominee.id !== id)
    );
  }
};

// Devuelve todas las categorías asignadas a una persona.
const getNomineeCategoryNames = (nominee) => categories
  .filter((category) => nomineeBelongsToCategory(nominee, category.id))
  .map((category) => category.name);

// Personas que coinciden con el filtro de categoría.
const filteredNominees =
  filterCategory === "all"
    ? nominees
    : nominees.filter((nominee) => nomineeBelongsToCategory(nominee, Number(filterCategory)));


  const ceremonyThemeStyle = {
    "--ba-gold": ceremonySettings.primaryColor || DEFAULT_CEREMONY_SETTINGS.primaryColor,
    "--ba-gold-bright": ceremonySettings.secondaryColor || DEFAULT_CEREMONY_SETTINGS.secondaryColor,
    "--ba-event-background": ceremonySettings.backgroundColor || DEFAULT_CEREMONY_SETTINGS.backgroundColor,
  };

  const presenterRemoteUrl = serverInfo?.localIp
    ? `http://${serverInfo.localIp}:${serverInfo.frontendPort || 5173}/control`
    : "";
  const publicVoteUrl = serverInfo?.localIp
    ? `http://${serverInfo.localIp}:${serverInfo.frontendPort || 5173}/votar`
    : "";

  const saveCeremonySettings = (settings) => new Promise((resolve) => {
    const socket = socketRef.current;
    if (!socket?.connected) {
      const result = { success: false, message: "Conecta el servidor local para guardar la identidad de la ceremonia." };
      setCeremonySettingsStatus(result.message);
      resolve(result);
      return;
    }

    setCeremonySettingsStatus("Guardando identidad de la ceremonia…");
    socket.emit("host:ceremony-settings", settings, (result) => {
      if (!result?.success) {
        setCeremonySettingsStatus(result?.message || "No se pudo guardar la identidad de la ceremonia.");
        resolve(result || { success: false });
        return;
      }
      setCeremonySettings(result.ceremonySettings || DEFAULT_CEREMONY_SETTINGS);
      setCeremonySettingsStatus(result.message || "Identidad de la ceremonia guardada.");
      resolve(result);
    });
  });

  const saveAudioSettings = (settings) => {
    const socket = socketRef.current;
    if (!socket?.connected) {
      setAudioStatusMessage("Conecta el servidor local para guardar los controles de audio.");
      return;
    }
    socket.emit("host:audio-settings", settings, (result) => {
      if (!result?.success) {
        setAudioStatusMessage(result?.message || "No se pudieron guardar los controles de audio.");
        return;
      }
      setAudioConfig(result.audioConfig || DEFAULT_AUDIO_CONFIG);
      setAudioStatusMessage("Configuración de audio guardada.");
    });
  };

  const uploadAudioAsset = (key, file) => {
    const socket = socketRef.current;
    if (!socket?.connected) {
      setAudioStatusMessage("El servidor local no está conectado.");
      return;
    }
    if (!file) return;
    if (file.size > 18 * 1024 * 1024) {
      setAudioStatusMessage("El archivo supera el límite de 18 MB.");
      return;
    }

    const extension = file.name.split(".").pop()?.toLowerCase();
    const mimeByExtension = {
      mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg",
      m4a: "audio/mp4", aac: "audio/aac", webm: "audio/webm",
    };
    let mimeType = file.type?.startsWith("audio/") ? file.type.toLowerCase() : mimeByExtension[extension];
    if (["audio/x-wav", "audio/wave"].includes(mimeType)) mimeType = "audio/wav";
    if (mimeType === "audio/x-m4a") mimeType = "audio/mp4";
    if (mimeType === "audio/mp3") mimeType = "audio/mpeg";
    if (!mimeType || !Object.values(mimeByExtension).includes(mimeType)) {
      setAudioStatusMessage("Formato no compatible. Usa MP3, WAV, OGG, M4A, AAC o WebM.");
      return;
    }

    setAudioBusyKey(key);
    setAudioStatusMessage("Subiendo archivo de audio…");
    const reader = new FileReader();
    reader.onerror = () => {
      setAudioBusyKey("");
      setAudioStatusMessage("No se pudo leer el archivo seleccionado.");
    };
    reader.onload = () => {
      socket.emit("host:audio-upload", {
        key,
        originalName: file.name,
        mimeType,
        dataUrl: String(reader.result).replace(/^data:[^;]+;base64,/, `data:${mimeType};base64,`),
      }, (result) => {
        setAudioBusyKey("");
        if (!result?.success) {
          setAudioStatusMessage(result?.message || "No se pudo guardar el audio.");
          return;
        }
        setAudioConfig(result.audioConfig || DEFAULT_AUDIO_CONFIG);
        setAudioStatusMessage(result.message || "Audio guardado correctamente.");
      });
    };
    reader.readAsDataURL(file);
  };

  const deleteAudioAsset = (key) => {
    const socket = socketRef.current;
    if (!socket?.connected) return;
    if (!window.confirm(`¿Deseas eliminar esta pista de ${ceremonySettings.awardsName}?`)) return;
    setAudioBusyKey(key);
    socket.emit("host:audio-delete", { key }, (result) => {
      setAudioBusyKey("");
      if (!result?.success) {
        setAudioStatusMessage(result?.message || "No se pudo eliminar el audio.");
        return;
      }
      setAudioConfig(result.audioConfig || DEFAULT_AUDIO_CONFIG);
      setAudioStatusMessage("Pista eliminada.");
    });
  };

  const stopAudioPreview = () => {
    if (audioPreviewRef.current) {
      audioPreviewRef.current.pause();
      audioPreviewRef.current.currentTime = 0;
      audioPreviewRef.current = null;
    }
    setAudioPreviewUrl("");
  };

  const previewAudioAsset = (asset) => {
    if (!asset?.url) return;
    stopAudioPreview();
    const player = new Audio(asset.url);
    const isEffect = ["drumroll", "applause", "whistles"].includes(asset.key);
    const volume = audioConfig.settings?.muted
      ? 0
      : Math.max(0, Math.min(1, isEffect
        ? audioConfig.settings?.effectsVolume ?? 0.82
        : audioConfig.settings?.musicVolume ?? 0.38) * (audioConfig.settings?.masterVolume ?? 1.0));
    player.volume = volume;
    player.onended = () => setAudioPreviewUrl("");
    audioPreviewRef.current = player;
    setAudioPreviewUrl(asset.url);
    player.play().catch(() => {
      setAudioStatusMessage("El navegador bloqueó la vista previa. Prueba de nuevo desde la computadora.");
      setAudioPreviewUrl("");
    });
  };

  const playRemoteAudioTest = (key) => {
    const victorySongs = audioConfig.assets?.victorySongs || (audioConfig.assets?.victory ? [audioConfig.assets.victory] : []);
    const asset = key === "victory" && victorySongs.length
      ? victorySongs[Math.floor(Math.random() * victorySongs.length)]
      : audioConfig.assets?.[key];
    if (!asset?.url) return;
    if (audioPreviewRef.current) {
      audioPreviewRef.current.pause();
      audioPreviewRef.current.currentTime = 0;
    }
    const player = new Audio(asset.url);
    audioPreviewRef.current = player;
    const isMusic = ["ceremony", "voting", "victory"].includes(key);
    const volume = audioConfig.settings?.muted ? 0 : (isMusic
      ? audioConfig.settings?.musicVolume ?? 0.38
      : audioConfig.settings?.effectsVolume ?? 0.82) * (audioConfig.settings?.masterVolume ?? 1.0);
    player.volume = Math.max(0, Math.min(1, volume));
    player.play().catch(() => setAudioNeedsInteraction(true));
  };

  const activatePresentationAudio = () => {
    const players = Object.values(audioPlayersRef.current);
    Promise.all(players.map((player) => player?.play?.().catch(() => null))).finally(() => {
      setAudioNeedsInteraction(false);
    });
  };

  const currentPage = navigation.find(
    (item) => item.id === activePage
  );

  const currentPresentationCategory = categories[presentationCategoryIndex];
  const currentPresentationNominees = currentPresentationCategory
    ? nominees.filter((nominee) => nomineeBelongsToCategory(nominee, currentPresentationCategory.id))
    : [];
  presentationCategoryIdRef.current = currentPresentationCategory?.id ?? null;
  const previewWinner = currentPresentationNominees.find(
    (nominee) => String(nominee.id) === String(previewWinnerId)
  );
  const currentPresentationNomineesCount = currentPresentationNominees.length;

  // Calcula una cuadrícula estable antes de revelar al primer nominado.
  // Así todas las tarjetas conservan el mismo tamaño durante la secuencia.
  const nomineeGridColumns = currentPresentationNomineesCount <= 3
    ? Math.max(currentPresentationNomineesCount, 1)
    : Math.min(5, Math.ceil(Math.sqrt(currentPresentationNomineesCount)));
  const nomineeGridRows = currentPresentationNomineesCount > 0
    ? Math.ceil(currentPresentationNomineesCount / nomineeGridColumns)
    : 1;
  const nomineeGridMaxWidth = Math.min(
    1100,
    nomineeGridColumns * 250 + (nomineeGridColumns - 1) * 18
  );
  const nomineeCardHeight = nomineeGridRows === 1
    ? "clamp(250px, 39vh, 360px)"
    : nomineeGridRows === 2
      ? "clamp(210px, 28vh, 270px)"
      : nomineeGridRows === 3
        ? "clamp(180px, 23vh, 220px)"
        : "clamp(140px, 17vh, 175px)";
  const nomineePhotoHeight = nomineeGridRows === 1
    ? "clamp(145px, 24vh, 225px)"
    : nomineeGridRows === 2
      ? "clamp(95px, 14vh, 140px)"
      : nomineeGridRows === 3
        ? "clamp(70px, 11vh, 115px)"
        : "clamp(55px, 8vh, 80px)";
  const nomineeGridStyle = {
    gridTemplateColumns: `repeat(${nomineeGridColumns}, minmax(0, 1fr))`,
    maxWidth: `${nomineeGridMaxWidth}px`,
    "--ba-nominee-card-height": nomineeCardHeight,
    "--ba-nominee-photo-height": nomineePhotoHeight,
  };

  const audioMode = !ceremony || presentationScene === "finished"
    ? "off"
    : presentationScene === "voting"
      ? "voting"
      : presentationScene === "winnerCountdown"
        ? "countdown"
        : presentationScene === "winnerReveal"
          ? "reveal"
          : "ceremony";
  const audioPlaybackKey = [
    audioMode,
    audioConfig.assets?.ceremony?.url || "",
    audioConfig.assets?.voting?.url || "",
    audioConfig.assets?.drumroll?.url || "",
    (audioConfig.assets?.victorySongs || (audioConfig.assets?.victory ? [audioConfig.assets.victory] : [])).map((song) => song.url).join(","),
    audioConfig.assets?.applause?.url || "",
    audioConfig.assets?.whistles?.url || "",
  ].join("|");

  // Música de categoría, redobles y celebración se reproducen en la PC de la presentación.
  // Los votos y el panel del público no reciben ni controlan estas pistas.
  useEffect(() => {
    const stopAllPlayers = (immediate = false) => {
      if (audioPreviewRef.current) {
        audioPreviewRef.current.pause();
        audioPreviewRef.current.currentTime = 0;
        audioPreviewRef.current = null;
      }
      for (const player of Object.values(audioPlayersRef.current)) {
        if (!player) continue;
        const stopPlayer = () => {
          player.pause();
          player.currentTime = 0;
          player.src = "";
        };
        if (immediate) {
          if (player.__fadeTimer) window.clearInterval(player.__fadeTimer);
          player.__fadeTimer = null;
          stopPlayer();
        } else {
          fadeAudioPlayer(player, 0, 220, stopPlayer);
        }
      }
      audioPlayersRef.current = {};
    };

    // En el inicio de la cuenta regresiva y en la revelación cortamos la escena anterior
    // de inmediato para respetar: solo redobles en el conteo; solo celebración al revelar.
    const immediateCut = ["countdown", "reveal"].includes(audioMode);
    stopAllPlayers(immediateCut);
    if (!ceremony || audioMode === "off") return undefined;

    const settings = audioConfig.settings || DEFAULT_AUDIO_CONFIG.settings;
    const playSlot = (slot, asset, loop, volumeType) => {
      if (!asset?.url) return;
      const player = new Audio(asset.url);
      player.preload = "auto";
      player.loop = loop;
      const channelVolume = volumeType === "music"
        ? Number(settings.musicVolume ?? 0.38)
        : Number(settings.effectsVolume ?? 0.82);
      const targetVolume = Math.max(0, Math.min(1, channelVolume * Number(settings.masterVolume ?? 1.0)));
      const fadeInDuration = slot === "drumroll" ? 0 : 180;
      player.volume = fadeInDuration === 0 ? targetVolume : 0;
      player.muted = Boolean(settings.muted);
      audioPlayersRef.current[slot] = player;
      player.play().then(() => {
        if (fadeInDuration > 0) fadeAudioPlayer(player, targetVolume, fadeInDuration);
        setAudioNeedsInteraction(false);
      }).catch(() => setAudioNeedsInteraction(true));
    };

    if (audioMode === "ceremony") {
      playSlot("ceremony", audioConfig.assets?.ceremony, true, "music");
    } else if (audioMode === "voting") {
      playSlot("voting", audioConfig.assets?.voting, true, "music");
    } else if (audioMode === "countdown") {
      // En la cuenta regresiva solo suenan los redobles.
      playSlot("drumroll", audioConfig.assets?.drumroll, true, "effects");
    } else if (audioMode === "reveal") {
      // Se elige una canción de victoria al azar; los efectos comienzan simultáneamente.
      const victorySongs = audioConfig.assets?.victorySongs || (audioConfig.assets?.victory ? [audioConfig.assets.victory] : []);
      const availableSongs = victorySongs.filter((song) => song?.url);
      const candidates = availableSongs.length > 1
        ? availableSongs.filter((song) => song.url !== lastVictorySongRef.current)
        : availableSongs;
      const selectedSong = candidates.length
        ? candidates[Math.floor(Math.random() * candidates.length)]
        : null;
      if (selectedSong) lastVictorySongRef.current = selectedSong.url;
      playSlot("victory", selectedSong, false, "music");
      playSlot("applause", audioConfig.assets?.applause, false, "effects");
      playSlot("whistles", audioConfig.assets?.whistles, false, "effects");
    }

    return undefined;
  }, [ceremony, audioPlaybackKey]);

  useEffect(() => {
    const settings = audioConfig.settings || DEFAULT_AUDIO_CONFIG.settings;
    for (const [slot, player] of Object.entries(audioPlayersRef.current)) {
      if (!player) continue;
      if (player.__fadeTimer) {
        window.clearInterval(player.__fadeTimer);
        player.__fadeTimer = null;
      }
      const isMusic = ["ceremony", "voting", "victory"].includes(slot);
      const channelVolume = isMusic
        ? Number(settings.musicVolume ?? 0.38)
        : Number(settings.effectsVolume ?? 0.82);
      player.volume = settings.muted ? 0 : Math.max(0, Math.min(1, channelVolume * Number(settings.masterVolume ?? 1.0)));
      player.muted = Boolean(settings.muted);
    }
  }, [audioConfig.settings?.musicVolume, audioConfig.settings?.effectsVolume, audioConfig.settings?.masterVolume, audioConfig.settings?.muted]);

  useEffect(() => () => {
    for (const player of Object.values(audioPlayersRef.current)) player?.pause?.();
    audioPreviewRef.current?.pause?.();
  }, []);

  // Temporizadores visuales: 20 segundos para votar y 3 para la revelación.
  useEffect(() => {
    if (!ceremony || !["voting", "winnerCountdown"].includes(presentationScene)) {
      return undefined;
    }

    const timer = window.setInterval(() => {
      setPresentationSeconds((current) => Math.max(0, current - 1));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [ceremony, presentationScene]);

  // Cambia de escena al terminar cada cuenta regresiva.
  useEffect(() => {
    if (!ceremony) return;

    if (presentationScene === "voting" && presentationSeconds === 0) {
      setPresentationScene("votingClosed");
    }

    if (presentationScene === "winnerCountdown" && presentationSeconds === 0) {
      setPresentationScene("winnerReveal");
    }
  }, [ceremony, presentationScene, presentationSeconds]);

  // Lanza una lluvia abundante de confeti al revelar al ganador.
  useEffect(() => {
    if (
      !ceremony ||
      presentationScene !== "winnerReveal" ||
      !confettiCanvasRef.current
    ) {
      return undefined;
    }

    const goldConfetti = confetti.create(confettiCanvasRef.current, {
      resize: true,
      useWorker: false,
      disableForReducedMotion: true,
    });

    const colors = ["#f7e7b2", "#e5c477", "#c99a42", "#fff8e8", "#a9782e"];
    const duration = 5600;
    const animationEndsAt = Date.now() + duration;

    // Primer estallido central para acompañar la aparición del ganador.
    goldConfetti({
      particleCount: 175,
      spread: 105,
      startVelocity: 56,
      gravity: 0.95,
      ticks: 135,
      scalar: 1.12,
      origin: { x: 0.5, y: 0.58 },
      colors,
    });

    // Dos cañones laterales mantienen la celebración durante unos segundos.
    const confettiInterval = window.setInterval(() => {
      const remaining = animationEndsAt - Date.now();

      if (remaining <= 0) {
        window.clearInterval(confettiInterval);
        return;
      }

      const particleCount = Math.max(12, Math.round(68 * (remaining / duration)));

      goldConfetti({
        particleCount,
        angle: 60,
        spread: 72,
        startVelocity: 52,
        gravity: 0.92,
        ticks: 115,
        scalar: 1.05,
        origin: { x: 0.02, y: 0.68 },
        colors,
      });

      goldConfetti({
        particleCount,
        angle: 120,
        spread: 72,
        startVelocity: 52,
        gravity: 0.92,
        ticks: 115,
        scalar: 1.05,
        origin: { x: 0.98, y: 0.68 },
        colors,
      });
    }, 320);

    return () => {
      window.clearInterval(confettiInterval);
      goldConfetti.reset();
    };
  }, [ceremony, presentationScene, previewWinnerId]);

  const advancePresentation = () => {
    if (presentationScene === "welcome") {
      setPresentationScene("category");
      return;
    }

    if (presentationScene === "category") {
      setVisibleNomineeCount(0);
      setPresentationScene("nominees");
      return;
    }

    if (presentationScene === "nominees") {
      // Cada pulsación revela exactamente un nominado.
      if (visibleNomineeCount < currentPresentationNominees.length) {
        setVisibleNomineeCount((count) =>
          Math.min(count + 1, currentPresentationNominees.length)
        );
        return;
      }

      // Una vez presentados todos, la siguiente pulsación abre la votación.
      setPreviewWinnerId("");
      setConfirmedWinnerId("");
      if (currentPresentationNominees.length > 0) {
        setPresentationSeconds(20);
        setPresentationScene("voting");
      } else {
        setPresentationScene("votingClosed");
      }
      return;
    }

    if (presentationScene === "votingClosed") {
      if (currentPresentationNominees.length === 0) {
        const nextCategoryIndex = presentationCategoryIndex + 1;
        if (nextCategoryIndex < categories.length) {
          setPresentationCategoryIndex(nextCategoryIndex);
          setVisibleNomineeCount(0);
          setPreviewWinnerId("");
          setConfirmedWinnerId("");
          setPresentationScene("category");
        } else {
          setPresentationScene("finished");
        }
        return;
      }
      if (!confirmedWinnerId) return;
      setPreviewWinnerId(confirmedWinnerId);
      setPresentationSeconds(3);
      setPresentationScene("winnerCountdown");
      return;
    }

    if (presentationScene === "winnerReveal") {
      const nextCategoryIndex = presentationCategoryIndex + 1;
      if (nextCategoryIndex < categories.length) {
        setPresentationCategoryIndex(nextCategoryIndex);
        setPresentationSeconds(0);
        setVisibleNomineeCount(0);
        setPreviewWinnerId("");
        setConfirmedWinnerId("");
        setPresentationScene("category");
      } else {
        setPresentationScene("finished");
      }
    }

    if (presentationScene === "finished") {
      setPresentationCategoryIndex(0);
      setPresentationSeconds(0);
      setPreviewWinnerId("");
      setConfirmedWinnerId("");
      setPresentationScene("welcome");
    }
  };

  const goBackPresentation = () => {
    if (presentationScene === "category") {
      setPresentationScene("welcome");
    } else if (presentationScene === "nominees") {
      if (visibleNomineeCount > 0) {
        setVisibleNomineeCount((count) => Math.max(count - 1, 0));
      } else {
        setPresentationScene("category");
      }
    } else if (["voting", "votingClosed", "winnerCountdown", "winnerReveal"].includes(presentationScene)) {
      // Una vez iniciada la votación no regresamos a escenas anteriores:
      // así no se reabre ni se altera una votación ya cerrada.
      return;
    } else if (presentationScene === "finished") {
      setPresentationScene("winnerReveal");
    }
  };

  const beginPreviewReveal = () => {
    if (!confirmedWinnerId) {
      window.alert("Primero confirma al ganador desde el teléfono del presentador.");
      return;
    }
    setPreviewWinnerId(confirmedWinnerId);
    setPresentationSeconds(3);
    setPresentationScene("winnerCountdown");
  };

  // Comandos que puede enviar el teléfono privado del presentador.
  // Los handlers se mantienen actualizados sin reconstruir la conexión.
  presenterCommandHandlersRef.current = {
    next: () => {
      if (!ceremony) return;
      if (presentationScene === "voting") {
        setPresentationSeconds(0);
      } else {
        advancePresentation();
      }
    },
    previous: () => {
      if (ceremony) goBackPresentation();
    },
    selectWinner: (payload) => {
      if (payload?.winnerId !== undefined) {
        setPreviewWinnerId(String(payload.winnerId));
      }
    },
    confirmWinner: (payload) => {
      const winnerId = String(payload?.winnerId || "");
      const belongsToCurrentCategory = currentPresentationNominees.some(
        (nominee) => String(nominee.id) === winnerId
      );
      if (belongsToCurrentCategory && presentationScene === "votingClosed") {
        setPreviewWinnerId(winnerId);
        setConfirmedWinnerId(winnerId);
      }
    },
    reveal: () => {
      if (ceremony && presentationScene === "votingClosed") beginPreviewReveal();
    },
    audioSettings: (payload) => saveAudioSettings(payload || {}),
    audioTest: (payload) => playRemoteAudioTest(String(payload?.key || "")),
  };

  // La computadora se conecta al servidor local y queda registrada como pantalla anfitriona.
  useEffect(() => {
    const socketUrl = `${window.location.protocol}//${window.location.hostname}:3001`;
    const socket = io(socketUrl, {
      reconnection: true,
      reconnectionAttempts: Infinity,
      timeout: 5000,
    });

    socketRef.current = socket;

    socket.on("connect", () => {
      setServerStatus("connected");
      socket.emit("host:register");
    });

    socket.on("server:info", (info) => setServerInfo(info));
    socket.on("host:initial-data", (data = {}) => {
      setCategories(Array.isArray(data.categories) ? data.categories : []);
      setNominees(Array.isArray(data.nominees) ? data.nominees : []);
      setAudioConfig(data.audioConfig || DEFAULT_AUDIO_CONFIG);
      setCeremonySettings(data.ceremonySettings || DEFAULT_CEREMONY_SETTINGS);
      setDataLoaded(true);
      setDatabaseSaveStatus("saved");
    });
    socket.on("host:audio-config", (config) => setAudioConfig(config || DEFAULT_AUDIO_CONFIG));
    socket.on("host:ceremony-settings-updated", (settings) => setCeremonySettings(settings || DEFAULT_CEREMONY_SETTINGS));
    socket.on("host:data-saved", () => setDatabaseSaveStatus("saved"));
    socket.on("host:data-error", (result = {}) => {
      console.error("No se pudieron guardar los datos permanentes:", result.message);
      setDatabaseSaveStatus("error");
    });
    socket.on("host:command", (command) => {
      const handler = presenterCommandHandlersRef.current[command?.action];
      if (handler) handler(command.payload);
    });
    socket.on("host:voting-expired", ({ categoryId } = {}) => {
      if (String(categoryId) === String(presentationCategoryIdRef.current)) {
        setPresentationSeconds(0);
        setPresentationScene((scene) => scene === "voting" ? "votingClosed" : scene);
        socket.emit("host:voting-expired-ack");
      }
    });
    socket.on("disconnect", () => setServerStatus("disconnected"));
    socket.on("connect_error", () => setServerStatus("disconnected"));

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  // Enviamos los datos base cuando cambian, incluyendo las fotografías.
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket?.connected || serverStatus !== "connected" || !dataLoaded) return;

    setDatabaseSaveStatus("saving");
    socket.emit("host:data", { categories, nominees }, (result) => {
      setDatabaseSaveStatus(result?.success ? "saved" : "error");

      // El servidor convierte las fotografías nuevas (Data URL) en archivos
      // locales y devuelve sus rutas. Actualizamos React para no reenviar
      // imágenes completas cada vez que cambie una categoría.
      if (result?.success && Array.isArray(result.data?.nominees)) {
        const savedById = new Map(
          result.data.nominees.map((nominee) => [String(nominee.id), nominee])
        );
        setNominees((current) => {
          let changed = false;
          const updated = current.map((nominee) => {
            const saved = savedById.get(String(nominee.id));
            if (nominee.photo?.startsWith("data:") && saved?.photo) {
              changed = true;
              return { ...nominee, photo: saved.photo };
            }
            return nominee;
          });
          return changed ? updated : current;
        });
      }
    });
  }, [categories, nominees, serverStatus, dataLoaded]);

  // El estado de presentación se sincroniza cada vez que cambia una escena o el contador.
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket?.connected || serverStatus !== "connected") return;

    socket.emit("host:state", {
      ceremony,
      ceremonyId: ceremonySessionId,
      scene: presentationScene,
      categoryIndex: presentationCategoryIndex,
      categoryId: currentPresentationCategory?.id ?? null,
      visibleNomineeCount,
      seconds: presentationSeconds,
      previewWinnerId,
      confirmedWinnerId,
    });
  }, [
    serverStatus,
    ceremony,
    ceremonySessionId,
    presentationScene,
    presentationCategoryIndex,
    currentPresentationCategory?.id,
    visibleNomineeCount,
    presentationSeconds,
    previewWinnerId,
    confirmedWinnerId,
  ]);

  // Atajos para manejar la presentación sin controles visibles.
  useEffect(() => {
    if (!ceremony) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeCeremony();
        return;
      }

      const target = event.target;
      const isInteractive = target && target.closest && target.closest("button, input, select, textarea");
      if (isInteractive) return;

      if (event.code === "Space" || event.key === "ArrowRight") {
        event.preventDefault();
        advancePresentation();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goBackPresentation();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [ceremony, presentationScene, presentationCategoryIndex, categories, nominees, previewWinnerId, visibleNomineeCount]);

  if (ceremony) {
    return (
      <main className={`ba-presentation ba-scene-${presentationScene}`} style={ceremonyThemeStyle}>
        <div className="ba-presentation-glow ba-glow-one" />
        <div className="ba-presentation-glow ba-glow-two" />
        <canvas
          ref={confettiCanvasRef}
          className="ba-confetti-canvas"
          aria-hidden="true"
        />

        <header className="ba-presentation-topbar">
          <div className="ba-presentation-brand">
            {ceremonySettings.logoUrl ? (
              <img className="ba-presentation-logo" src={ceremonySettings.logoUrl} alt="Logotipo del evento" />
            ) : (
              <span className="ba-brand-mark"><Award size={22} /></span>
            )}
            <span>{ceremonySettings.awardsName}</span>
          </div>
          <div className="ba-edition-label">CEREMONIA DE PREMIACIÓN</div>
          {audioNeedsInteraction && (
            <button className="ba-audio-unlock-button" onClick={activatePresentationAudio}>
              <Volume2 size={15} /> Activar sonido
            </button>
          )}
          <button className="ba-exit-presentation" onClick={closeCeremony}>
            <X size={17} /> Salir <span>ESC</span>
          </button>
        </header>

        <div className="ba-stage-content" key={`${presentationScene}-${presentationCategoryIndex}`}>
          {presentationScene === "welcome" && (
            <section className="ba-welcome-scene">
              <div className="ba-trophy-orbit">
                {ceremonySettings.logoUrl
                  ? <img className="ba-stage-event-logo" src={ceremonySettings.logoUrl} alt="Logotipo del evento" />
                  : <Trophy size={54} />}
              </div>
              {ceremonySettings.organization && <span className="ba-overline">{ceremonySettings.organization}</span>}
              <h1>{ceremonySettings.awardsName}</h1>
              <div className="ba-gold-rule" />
              <p className="ba-welcome-subtitle">{ceremonySettings.tagline || "La celebración está por comenzar."}</p>

              <div className="ba-connect-card ba-audience-connect-card">
                <div className="ba-connect-icon"><Wifi size={29} /></div>
                <div className="ba-audience-connect-copy">
                  <strong>PREPARA TU TELÉFONO</strong>
                  <p>Escanea el código QR. Podrás votar cuando se abra cada categoría.</p>
                </div>
                {publicVoteUrl ? (
                  <div className="ba-audience-qr-block">
                    <QRCodeSVG value={publicVoteUrl} size={132} level="H" includeMargin />
                    <small>ESCANEA PARA VOTAR</small>
                  </div>
                ) : (
                  <div className="ba-qr-placeholder" aria-label="Esperando conexión del servidor">
                    <span /><span /><span /><span /><span /><span /><span /><span /><span />
                  </div>
                )}
              </div>
              <p className="ba-preview-disclaimer">Conecta tu teléfono a la misma red Wi-Fi de la ceremonia.</p>
            </section>
          )}

          {presentationScene === "category" && currentPresentationCategory && (
            <section className="ba-category-scene">
              <span className="ba-overline">LA SIGUIENTE CATEGORÍA ES</span>
              <div className="ba-category-emblem"><Award size={42} /></div>
              <h2>{currentPresentationCategory.name}</h2>
              <div className="ba-gold-rule" />
              <p>{currentPresentationCategory.description || "Un reconocimiento a quienes hacen la diferencia."}</p>
              <span className="ba-category-index">CATEGORÍA {String(presentationCategoryIndex + 1).padStart(2, "0")} / {String(categories.length).padStart(2, "0")}</span>
            </section>
          )}

          {presentationScene === "nominees" && currentPresentationCategory && (
            <section className="ba-nominees-scene">
              <span className="ba-overline">LOS NOMINADOS DE ESTA CATEGORÍA</span>
              <h2>{currentPresentationCategory.name}</h2>
              {currentPresentationNominees.length === 0 ? (
                <div className="ba-no-nominees">Esta categoría todavía no tiene nominados.</div>
              ) : (
                <>
                <div className="ba-stage-nominees-grid" style={nomineeGridStyle}>
                  {currentPresentationNominees.map((nominee, index) => {
                    const isVisible = index < visibleNomineeCount;

                    return (
                      <article
                        className={`ba-stage-nominee ${
                          isVisible
                            ? "ba-nominee-enter"
                            : "ba-stage-nominee-empty"
                        } ${nomineeGridRows >= 2 ? "ba-nominee-card-dense" : ""} ${
                          nomineeGridRows >= 4 ? "ba-nominee-card-compact" : ""
                        }`}
                        key={nominee.id}
                      >
                        {isVisible ? (
                          <>
                            <div className="ba-stage-nominee-photo">
                              {nominee.photo ? (
                                <img src={nominee.photo} alt={nominee.name} />
                              ) : (
                                <div className="ba-stage-photo-placeholder"><Users size={42} /></div>
                              )}
                            </div>
                            <span className="ba-stage-nominee-number">NOMINADO {String(index + 1).padStart(2, "0")}</span>
                            <h3>{nominee.name}</h3>
                            <p>{nominee.description || " "}</p>
                          </>
                        ) : (
                          <>
                            <div className="ba-stage-nominee-photo ba-stage-nominee-photo-empty">
                              <Sparkles size={28} />
                            </div>
                            <span className="ba-stage-nominee-number">NOMINADO {String(index + 1).padStart(2, "0")}</span>
                            <h3>Por revelar</h3>
                            <p>Esperando presentación</p>
                          </>
                        )}
                      </article>
                    );
                  })}
                </div>
                <div className="ba-nominees-progress" aria-live="polite">
                  <div className="ba-nominees-progress-track">
                    <span
                      style={{
                        width: `${(visibleNomineeCount / currentPresentationNominees.length) * 100}%`,
                      }}
                    />
                  </div>
                  <p>
                    {visibleNomineeCount < currentPresentationNominees.length
                      ? `Presiona ESPACIO o → para presentar al nominado ${visibleNomineeCount + 1} de ${currentPresentationNominees.length}`
                      : "Todos los nominados presentados · presiona ESPACIO para comenzar la votación"}
                  </p>
                </div>
                </>
              )}
            </section>
          )}

          {presentationScene === "voting" && currentPresentationCategory && (
            <section className="ba-voting-scene">
              <span className="ba-overline">ES MOMENTO DE ELEGIR</span>
              <h2>{currentPresentationCategory.name}</h2>
              <div className="ba-countdown-ring">
                <div>
                  <strong>{String(presentationSeconds).padStart(2, "0")}</strong>
                  <span>SEGUNDOS</span>
                </div>
              </div>
              <h3>¡VOTEN AHORA!</h3>
              <p>Escanea el código y elige a tu favorito desde tu teléfono.</p>
              {publicVoteUrl && (
                <div className="ba-voting-qr-card">
                  <QRCodeSVG value={publicVoteUrl} size={112} level="H" includeMargin />
                  <span>ACCESO A LA VOTACIÓN</span>
                </div>
              )}
            </section>
          )}

          {presentationScene === "votingClosed" && currentPresentationCategory && (
            <section className="ba-closed-scene">
              <div className="ba-closed-icon"><Lock size={31} /></div>
              <span className="ba-overline">TIEMPO TERMINADO</span>
              <h2>VOTACIONES <span>CERRADAS</span></h2>
              <p>Gracias por participar en <strong>{currentPresentationCategory.name}</strong>.</p>
              <div className="ba-preview-winner-panel ba-private-result-note">
                <span>EL RESULTADO ESTÁ EN MANOS DEL PRESENTADOR</span>
                <p>En breve conoceremos a la persona ganadora.</p>
              </div>
            </section>
          )}

          {presentationScene === "winnerCountdown" && (
            <section className="ba-winner-countdown-scene">
              <span className="ba-overline">Y EL GANADOR ES...</span>
              <strong className="ba-big-countdown">{presentationSeconds}</strong>
              <div className="ba-gold-rule" />
              <p>La emoción está por revelarse.</p>
              <span className="ba-preview-disclaimer">EN LA VERSIÓN FINAL, AQUÍ SONARÁN LOS REDOBLES DE TAMBORES</span>
            </section>
          )}

          {presentationScene === "winnerReveal" && previewWinner && (
            <section className="ba-winner-reveal-scene">
              <div className="ba-confetti" aria-hidden="true">
                {Array.from({ length: 72 }, (_, index) => (
                  <span
                    key={index}
                    style={{
                      left: `${(index * 37) % 100}%`,
                      animationDelay: `${(index % 13) * 0.11}s`,
                      animationDuration: `${3.2 + (index % 6) * 0.35}s`,
                    }}
                  />
                ))}
              </div>
              <span className="ba-overline">EL RECONOCIMIENTO ES PARA</span>
              <div className="ba-winner-crown"><Crown size={34} /></div>
              <div className="ba-winner-photo">
                {previewWinner.photo ? <img src={previewWinner.photo} alt={previewWinner.name} /> : <Users size={55} />}
              </div>
              <h2>{previewWinner.name}</h2>
              <div className="ba-gold-rule" />
              <h3>{currentPresentationCategory?.name}</h3>
              <p className="ba-winner-celebration-label">¡FELICIDADES!</p>
              <span className="ba-preview-disclaimer">REVELACIÓN DE ENSAYO · AQUÍ SE REPRODUCIRÁN MÚSICA ÉPICA Y EFECTOS DE CELEBRACIÓN</span>
            </section>
          )}

          {presentationScene === "finished" && (
            <section className="ba-finished-scene">
              <div className="ba-trophy-orbit"><Trophy size={54} /></div>
              <span className="ba-overline">{ceremonySettings.awardsName}</span>
              <h2>GRACIAS POR <span>CELEBRAR</span></h2>
              <div className="ba-gold-rule" />
              <p>{ceremonySettings.tagline || "Gracias por ser parte de esta celebración."}</p>
              <span className="ba-preview-disclaimer">FIN DE LA PRESENTACIÓN DE ENSAYO</span>
            </section>
          )}
        </div>

        <footer className="ba-presentation-footer">
          <span>© Mizuki Software 2026</span>
          <div className="ba-key-hints">
            <span><kbd>←</kbd> Anterior</span>
            <span>
              <kbd>ESPACIO</kbd> / <kbd>→</kbd>{" "}
              {presentationScene === "nominees" && visibleNomineeCount < currentPresentationNominees.length
                ? "Mostrar siguiente nominado"
                : presentationScene === "nominees"
                  ? "Comenzar votación"
                  : presentationScene === "votingClosed"
                    ? confirmedWinnerId ? "Revelar ganador" : "Esperando confirmación del presentador"
                    : "Siguiente"}
            </span>
          </div>
        </footer>
      </main>
    );
  }

  return (
    <div className="app-layout">

      <aside className="sidebar">

        <div className="brand">
          <div className="brand-icon">
            <Award size={25} />
          </div>

          <div>
            <h2>AWARD</h2>
            <span>SIMULATOR</span>
          </div>
        </div>

        <div className="sidebar-label">MENÚ PRINCIPAL</div>

        <nav className="navigation">
          {navigation.map((item) => {
            const Icon = item.icon;

            return (
              <button
                key={item.id}
                className={`nav-item ${
                  activePage === item.id ? "active" : ""
                }`}
                onClick={() => setActivePage(item.id)}
              >
                <Icon size={19} />
                <span>{item.label}</span>

                {activePage === item.id && (
                  <ChevronRight size={16} className="nav-arrow" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="event-status">
            <span className="status-dot" />
            <span>Evento en preparación</span>
          </div>

          <div className="sidebar-version">
            AWARD SIMULATOR · 1.0
          </div>
        </div>

      </aside>

      <main className="main-content">

        <header className="topbar">
          <div>
            <span className="breadcrumb">
              AWARD SIMULATOR / ADMINISTRACIÓN
            </span>
            <h2>
              {activePage === "dashboard"
                ? "Panel de control"
                : currentPage?.label}
            </h2>
          </div>

          <div className="topbar-right">
            <div className="event-date">
              <CalendarDays size={17} />
              <span>Evento personalizable</span>
            </div>

            <div className="admin-avatar">AS</div>
          </div>
        </header>

        {activePage === "dashboard" ? (

          <section className="dashboard">

            <div className="welcome-section">
              <div>
                <span className="eyebrow">
                  <Sparkles size={14} />
                  CENTRO DE CONTROL
                </span>

                <h1>
                  Bienvenido a <span>{ceremonySettings.awardsName}.</span>
                </h1>

                <p>
                  {ceremonySettings.tagline || "Todo está listo para organizar una noche extraordinaria."}
                </p>
              </div>

              <button
                className="presentation-button"
                onClick={startCeremony}
              >
                <Play size={17} fill="currentColor" />
                Iniciar ceremonia
              </button>
            </div>

            <div className="section-heading">
              <div>
                <h3>Resumen del evento</h3>
                <p>Estado general de tu premiación.</p>
              </div>
            </div>

            <div className="stats-grid">

              <div className="stat-card">
                <div className="stat-icon">
                  <Tags size={21} />
                </div>
                <span className="stat-label">CATEGORÍAS</span>
                <strong>{categories.length}</strong>
                <span className="stat-footer">
                  {categories.length === 0
                    ? "Sin categorías creadas"
                    : "Categorías registradas"}
                </span>
              </div>

              <div className="stat-card">
                <div className="stat-icon">
                  <Users size={21} />
                </div>
                <span className="stat-label">NOMINADOS</span>
                <strong>{nominees.length}</strong>
                <span className="stat-footer">
                  {nominees.length === 0
                    ? "Sin nominaciones registradas"
                    : "Nominaciones registradas"}
                </span>
              </div>

              <div className="stat-card">
                <div className="stat-icon">
                  <Vote size={21} />
                </div>
                <span className="stat-label">VOTOS RECIBIDOS</span>
                <strong>—</strong>
                <span className="stat-footer">
                  Se habilitarán al conectar los teléfonos
                </span>
              </div>

              <div className="stat-card">
                <div className="stat-icon">
                  <Trophy size={21} />
                </div>
                <span className="stat-label">GANADORES</span>
                <strong>—</strong>
                <span className="stat-footer">
                  Pendientes de la ceremonia
                </span>
              </div>

            </div>

            <div className="content-grid">

              <div className="panel">
                <div className="panel-heading">
                  <div>
                    <h3>Preparación del evento</h3>
                    <p>Configura los elementos de tu ceremonia.</p>
                  </div>
                  <Sparkles size={20} />
                </div>

                <div className="setup-list">
                  {[
                    ["Crear categorías", "Organiza las diferentes premiaciones", "categories"],
                    ["Agregar nominados", "Registra participantes y fotografías", "nominees"],
                    ["Configurar votaciones", "Prepara el sistema de votación", "voting"],
                    ["Configurar audio", "Administra música y efectos de la ceremonia", "audio"],
                  ].map(([title, description, page], index) => (
                    <button
                      key={page}
                      className="setup-item"
                      onClick={() => setActivePage(page)}
                    >
                      <span className="setup-number">0{index + 1}</span>
                      <span className="setup-info">
                        <strong>{title}</strong>
                        <small>{description}</small>
                      </span>
                      <ChevronRight size={19} />
                    </button>
                  ))}
                </div>
              </div>

              <div className="panel presentation-panel">
                <div className="presentation-decoration">
                  <Trophy size={48} />
                  <Sparkles size={20} />
                </div>

                <span className="eyebrow">MODO PRESENTACIÓN</span>
                <h3>El escenario está esperando.</h3>
                <p>
                  Prepara tu pantalla para proyectar una ceremonia
                  llena de momentos inolvidables.
                </p>

                <button
                  className="secondary-button"
                  onClick={startCeremony}
                >
                  <MonitorPlay size={17} />
                  Abrir presentación
                </button>
              </div>

            </div>

            <section className="panel ba-remote-pairing-panel">
              <div className="ba-remote-pairing-copy">
                <span className="eyebrow"><Wifi size={14} /> CONTROL REMOTO</span>
                <h3>Tu teléfono será la cabina del presentador.</h3>
                <p>
                  Conecta ambos dispositivos a la misma red Wi-Fi. Escanea el código
                  desde el teléfono del presentador para consultar la ceremonia y manejar
                  las escenas sin acercarte a la computadora.
                </p>
                <div className={`ba-server-status ${serverStatus === "connected" ? "is-online" : "is-offline"}`}>
                  <span />
                  {serverStatus === "connected" ? "Servidor local conectado" : "Servidor local desconectado"}
                </div>
                {serverStatus === "connected" && (
                  <small className="ba-remote-help">
                    {!dataLoaded
                      ? "Cargando categorías y nominados guardados…"
                      : databaseSaveStatus === "saving"
                        ? "Guardando cambios…"
                        : databaseSaveStatus === "error"
                          ? "No se pudo guardar. Revisa la terminal del servidor."
                          : "Categorías, nominados y fotografías guardados permanentemente."}
                  </small>
                )}
                {serverInfo?.presenterPin && (
                  <div className="ba-presenter-pin">
                    <span>CLAVE PRIVADA DEL PRESENTADOR</span>
                    <strong>{serverInfo.presenterPin}</strong>
                  </div>
                )}
                {serverStatus !== "connected" && (
                  <small className="ba-remote-help">
                    Inicia server.cjs y Vite en dos terminales para habilitar el acceso móvil.
                  </small>
                )}
              </div>
              <div className="ba-remote-qr-wrap">
                {presenterRemoteUrl ? (
                  <QRCodeSVG value={presenterRemoteUrl} size={150} level="H" includeMargin />
                ) : (
                  <div className="ba-remote-qr-placeholder"><Wifi size={35} /></div>
                )}
                <span>ESCANEA PARA ABRIR EL CONTROL</span>
                {presenterRemoteUrl && <small>{presenterRemoteUrl}</small>}
              </div>
            </section>

            <footer className="dashboard-footer">
              <span>{ceremonySettings.awardsName}</span>
              <span>{ceremonySettings.organization || "AWARD SIMULATOR"}</span>
            </footer>

          </section>

        ) : activePage === "categories" ? (

          <section className="categories-page">

            <div className="categories-intro">
              <div>
                <span className="eyebrow">
                  <Sparkles size={14} />
                  ORGANIZACIÓN DEL EVENTO
                </span>

                <h1>Gestión de <span>categorías.</span></h1>

                <p>
                  Define los premios que formarán parte de la ceremonia.
                </p>
              </div>

              {!showForm && (
                <button
                  className="presentation-button"
                  onClick={() => setShowForm(true)}
                >
                  <Plus size={18} />
                  Nueva categoría
                </button>
              )}
            </div>

            {showForm && (
              <div className="panel category-form-panel">

                <div className="panel-heading">
                  <div>
                    <h3>
                      {editingId !== null
                        ? "Editar categoría"
                        : "Nueva categoría"}
                    </h3>
                    <p>
                      Escribe la información del premio.
                    </p>
                  </div>

                  <button
                    className="icon-button"
                    onClick={resetForm}
                    title="Cerrar formulario"
                  >
                    <X size={19} />
                  </button>
                </div>

                <form onSubmit={saveCategory}>
                  <div className="form-group">
                    <label htmlFor="categoryName">
                      Nombre de la categoría
                    </label>

                    <input
                      id="categoryName"
                      type="text"
                      placeholder="Ej. Mejor compañero"
                      value={categoryName}
                      onChange={(event) =>
                        setCategoryName(event.target.value)
                      }
                      maxLength={60}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="categoryDescription">
                      Descripción
                    </label>

                    <textarea
                      id="categoryDescription"
                      placeholder="Describe brevemente este premio..."
                      value={categoryDescription}
                      onChange={(event) =>
                        setCategoryDescription(event.target.value)
                      }
                      rows={3}
                      maxLength={200}
                    />
                  </div>

                  <div className="form-actions">
                    <button
                      type="button"
                      className="cancel-button"
                      onClick={resetForm}
                    >
                      Cancelar
                    </button>

                    <button
                      type="submit"
                      className="presentation-button"
                    >
                      <Save size={17} />
                      {editingId !== null
                        ? "Guardar cambios"
                        : "Crear categoría"}
                    </button>
                  </div>
                </form>

              </div>
            )}

            <div className="categories-list-heading">
              <div>
                <h3>Categorías registradas</h3>
                <p>
                  {categories.length}{" "}
                  {categories.length === 1
                    ? "categoría creada"
                    : "categorías creadas"}
                </p>
              </div>
            </div>

            {categories.length === 0 ? (

              <div className="empty-categories">
                <div className="empty-category-icon">
                  <Tag size={32} />
                </div>

                <h3>Aún no hay categorías</h3>

                <p>
                  Comienza creando la primera categoría de tu ceremonia.
                </p>

                {!showForm && (
                  <button
                    className="secondary-button"
                    onClick={() => setShowForm(true)}
                  >
                    <Plus size={17} />
                    Crear primera categoría
                  </button>
                )}
              </div>

            ) : (

              <div className="categories-grid">
                {categories.map((category, index) => (
                  <article
                    className="category-card"
                    key={category.id}
                  >
                    <div className="category-card-top">
                      <div className="category-card-icon">
                        <Trophy size={22} />
                      </div>

                      <span className="category-number">
                        PREMIO {String(index + 1).padStart(2, "0")}
                      </span>
                    </div>

                    <h3>{category.name}</h3>

                    <p>
                      {category.description ||
                        "Sin descripción."}
                    </p>

                    <div className="category-card-footer">
                      <span>
                        <Users size={15} />
                        {nominees.filter(
                          (nominee) => nomineeBelongsToCategory(nominee, category.id)
                        ).length} nominados
                      </span>

                      <div className="category-actions">
                        <button
                          className="icon-button"
                          onClick={() => editCategory(category)}
                          title="Editar categoría"
                        >
                          <Pencil size={16} />
                        </button>

                        <button
                          className="icon-button delete-button"
                          onClick={() => deleteCategory(category.id)}
                          title="Eliminar categoría"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>

            )}

            <button
              className="back-dashboard-button"
              onClick={() => setActivePage("dashboard")}
            >
              <ArrowLeft size={16} />
              Volver al dashboard
            </button>

          </section>

        ) : activePage === "nominees" ? (

          <section className="nominees-page">

            <div className="nominees-intro">
              <div>
                <span className="eyebrow">
                  <Sparkles size={14} />
                  ORGANIZACIÓN DEL EVENTO
                </span>

                <h1>Gestión de <span>nominados.</span></h1>

                <p>
                  Registra a los participantes de cada categoría.
                </p>
              </div>

              {!showNomineeForm && categories.length > 0 && (
                <button
                  className="presentation-button"
                  onClick={() => setShowNomineeForm(true)}
                >
                  <Plus size={18} />
                  Nuevo nominado
                </button>
              )}
            </div>

            {showNomineeForm && (
              <div className="panel nominee-form-panel">

                <div className="panel-heading">
                  <div>
                    <h3>
                      {editingNomineeId !== null
                        ? "Editar nominación"
                        : "Nueva nominación"}
                    </h3>
                    <p>Completa los datos del participante.</p>
                  </div>

                  <button
                    className="icon-button"
                    onClick={resetNomineeForm}
                    title="Cerrar formulario"
                  >
                    <X size={19} />
                  </button>
                </div>

                <form onSubmit={saveNominee}>

                  <div className="form-group">
                    <label htmlFor="nomineeName">
                      Nombre del nominado
                    </label>

                    <input
                      id="nomineeName"
                      type="text"
                      placeholder="Ej. Ana García"
                      value={nomineeName}
                      onChange={(event) =>
                        setNomineeName(event.target.value)
                      }
                      maxLength={60}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label>
                      Categorías
                    </label>
                    <p className="nominee-category-help">
                      Selecciona todas las categorías en las que participará esta persona.
                      Solo tendrás que registrar su nombre y fotografía una vez.
                    </p>

                    <div className="nominee-category-options">
                      {categories.map((category) => {
                        const categoryValue = String(category.id);
                        const isSelected = nomineeCategoryIds.includes(categoryValue);

                        return (
                          <label
                            className={`nominee-category-option ${isSelected ? "selected" : ""}`}
                            key={category.id}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleNomineeCategory(category.id)}
                            />
                            <span className="nominee-category-checkbox" aria-hidden="true" />
                            <span className="nominee-category-option-name">{category.name}</span>
                          </label>
                        );
                      })}
                    </div>
                    <small className="field-hint">
                      {nomineeCategoryIds.length === 0
                        ? "Selecciona al menos una categoría."
                        : `${nomineeCategoryIds.length} ${nomineeCategoryIds.length === 1 ? "categoría seleccionada" : "categorías seleccionadas"}.`}
                    </small>
                  </div>

                  <div className="form-group">
                    <label htmlFor="nomineeDescription">
                      Descripción
                    </label>

                    <textarea
                      id="nomineeDescription"
                      placeholder="Escribe una breve descripción..."
                      value={nomineeDescription}
                      onChange={(event) =>
                        setNomineeDescription(event.target.value)
                      }
                      rows={3}
                      maxLength={200}
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="nomineePhoto">
                      Fotografía
                    </label>

                    <input
                      id="nomineePhoto"
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoChange}
                    />

                    {nomineePhoto && (
                      <div className="photo-preview">
                        <img
                          src={nomineePhoto}
                          alt="Vista previa del nominado"
                        />

                        <button
                          type="button"
                          className="cancel-button"
                          onClick={() => setNomineePhoto("")}
                        >
                          Quitar fotografía
                        </button>
                      </div>
                    )}

                    <small className="field-hint">
                      Formatos de imagen habituales. Máximo 2 MB.
                    </small>
                  </div>

                  <div className="form-actions">
                    <button
                      type="button"
                      className="cancel-button"
                      onClick={resetNomineeForm}
                    >
                      Cancelar
                    </button>

                    <button
                      type="submit"
                      className="presentation-button"
                    >
                      <Save size={17} />
                      {editingNomineeId !== null
                        ? "Guardar cambios"
                        : "Registrar nominado"}
                    </button>
                  </div>

                </form>
              </div>
            )}

            <div className="nominees-list-heading">
              <div>
                <h3>Nominados registrados</h3>
                <p>
                  {filteredNominees.length} nominaciones encontradas
                </p>
              </div>

              <div className="nominee-filter">
                <Tags size={17} />

                <select
                  value={filterCategory}
                  onChange={(event) =>
                    setFilterCategory(event.target.value)
                  }
                >
                  <option value="all">Todas las categorías</option>

                  {categories.map((category) => (
                    <option
                      key={category.id}
                      value={category.id}
                    >
                      {category.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {categories.length === 0 ? (

              <div className="empty-categories">
                <div className="empty-category-icon">
                  <Tags size={32} />
                </div>

                <h3>Primero necesitas crear categorías</h3>

                <p>
                  Los nominados deben pertenecer a una categoría.
                  Crea al menos una para comenzar.
                </p>

                <button
                  className="secondary-button"
                  onClick={() => setActivePage("categories")}
                >
                  <Plus size={17} />
                  Crear categoría
                </button>
              </div>

            ) : filteredNominees.length === 0 ? (

              <div className="empty-categories">
                <div className="empty-category-icon">
                  <Users size={32} />
                </div>

                <h3>No hay nominados todavía</h3>

                <p>
                  Registra al primer participante de tu ceremonia.
                </p>

                <button
                  className="secondary-button"
                  onClick={() => setShowNomineeForm(true)}
                >
                  <Plus size={17} />
                  Registrar nominado
                </button>
              </div>

            ) : (

              <div className="nominees-grid">

                {filteredNominees.map((nominee, index) => (
                  <article
                    className="nominee-card"
                    key={nominee.id}
                  >

                    <div className="nominee-photo">
                      {nominee.photo ? (
                        <img
                          src={nominee.photo}
                          alt={nominee.name}
                        />
                      ) : (
                        <div className="nominee-photo-placeholder">
                          <Users size={35} />
                        </div>
                      )}

                      <span className="nominee-number">
                        NOMINADO {String(index + 1).padStart(2, "0")}
                      </span>
                    </div>

                    <div className="nominee-card-content">
                      <span className="nominee-category">
                        <Tags size={14} />
                        {getNomineeCategoryNames(nominee).join(" · ")}
                      </span>

                      <h3>{nominee.name}</h3>

                      <p>
                        {nominee.description || "Sin descripción."}
                      </p>

                      <div className="nominee-card-footer">
                        <button
                          className="icon-button"
                          onClick={() => editNominee(nominee)}
                          title="Editar nominación"
                        >
                          <Pencil size={16} />
                        </button>

                        <button
                          className="icon-button delete-button"
                          onClick={() => deleteNominee(nominee.id)}
                          title="Eliminar nominación"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>

                  </article>
                ))}

              </div>
            )}

            <button
              className="back-dashboard-button"
              onClick={() => setActivePage("dashboard")}
            >
              <ArrowLeft size={16} />
              Volver al dashboard
            </button>

          </section>

        ) : activePage === "voting" ? (

          <section className="categories-page ba-voting-admin-page">
            <div className="categories-intro">
              <div>
                <span className="eyebrow"><Wifi size={14} /> VOTACIÓN EN TIEMPO REAL</span>
                <h1>Centro de <span>votaciones.</span></h1>
                <p>Los votos se habilitan automáticamente durante cada categoría de la ceremonia.</p>
              </div>
            </div>

            <div className="content-grid">
              <div className="panel">
                <div className="panel-heading">
                  <div>
                    <h3>Reglas de participación</h3>
                    <p>La misma dinámica se aplica a todas las categorías.</p>
                  </div>
                  <Vote size={21} />
                </div>
                <div className="setup-list">
                  <div className="setup-item">
                    <span className="setup-number">20s</span>
                    <span className="setup-info"><strong>Tiempo por categoría</strong><small>La votación se cierra automáticamente al terminar el contador.</small></span>
                  </div>
                  <div className="setup-item">
                    <span className="setup-number">01</span>
                    <span className="setup-info"><strong>Un voto por teléfono y categoría</strong><small>El servidor rechaza un segundo voto del mismo navegador en esa categoría.</small></span>
                  </div>
                  <div className="setup-item">
                    <span className="setup-number"><Lock size={15} /></span>
                    <span className="setup-info"><strong>Resultados privados</strong><small>Solo el presentador consulta conteos y líderes desde su teléfono.</small></span>
                  </div>
                </div>
              </div>

              <div className="panel ba-voting-access-panel">
                <div className="panel-heading">
                  <div>
                    <h3>Acceso del público</h3>
                    <p>Este código se mostrará también en la presentación.</p>
                  </div>
                  <Wifi size={21} />
                </div>
                {publicVoteUrl ? (
                  <div className="ba-voting-admin-qr">
                    <QRCodeSVG value={publicVoteUrl} size={180} level="H" includeMargin />
                    <strong>ESCANEA PARA VOTAR</strong>
                    <span>{publicVoteUrl}</span>
                  </div>
                ) : (
                  <div className="ba-voting-no-server">
                    <Wifi size={28} />
                    <strong>Servidor local desconectado</strong>
                    <span>Inicia node server.cjs y Vite para generar el código de acceso.</span>
                  </div>
                )}
              </div>
            </div>

            <div className="panel ba-voting-privacy-panel">
              <div className="panel-heading">
                <div>
                  <h3>Privacidad del resultado</h3>
                  <p>El público solamente recibe el estado de la votación y la confirmación de su propio voto.</p>
                </div>
                <ShieldCheck size={21} />
              </div>
              <p>Los conteos y quién lleva la delantera se envían únicamente al control autenticado del presentador. La pantalla pública no muestra estadísticas antes de revelar al ganador.</p>
            </div>

            <button className="back-dashboard-button" onClick={() => setActivePage("dashboard")}>
              <ArrowLeft size={16} /> Volver al dashboard
            </button>
          </section>

        ) : activePage === "settings" ? (

          <CeremonyIdentitySettings
            settings={ceremonySettings}
            statusMessage={ceremonySettingsStatus}
            onSave={saveCeremonySettings}
            onBackDashboard={() => setActivePage("dashboard")}
          />

        ) : activePage === "audio" ? (

          <AudioSettings
            audioConfig={audioConfig}
            busyKey={audioBusyKey}
            statusMessage={audioStatusMessage}
            previewingUrl={audioPreviewUrl}
            onUpload={uploadAudioAsset}
            onDelete={deleteAudioAsset}
            onSaveSettings={saveAudioSettings}
            onPreview={previewAudioAsset}
            onStopPreview={stopAudioPreview}
            onBackDashboard={() => setActivePage("dashboard")}
          />

        ) : (

          <section className="placeholder-page">
            <div className="placeholder-icon">
              {currentPage && <currentPage.icon size={35} />}
            </div>

            <span className="eyebrow">AWARD SIMULATOR</span>
            <h1>{currentPage?.label}</h1>
            <p>Este módulo será desarrollado en una siguiente etapa.</p>

            <button
              className="secondary-button"
              onClick={() => setActivePage("dashboard")}
            >
              Volver al dashboard
            </button>
          </section>

        )}

        <footer className="app-copyright">© Mizuki Software 2026</footer>
      </main>
    </div>
  );
}

function App() {
  useEffect(() => { document.title = "Award Simulator"; }, []);
  const route = window.location.pathname.replace(/\/+$/, "");
  if (route === "/control") return <PresenterRemote />;
  if (route === "/votar") return <AudienceVoting />;
  return <MainApp />;
}

export default App;
