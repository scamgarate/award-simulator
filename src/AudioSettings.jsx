import { useEffect, useState } from "react";
import {
  AudioLines,
  CheckCircle2,
  Music2,
  Pause,
  Play,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Drum,
  Trophy,
  PartyPopper,
} from "lucide-react";
import "./audio-settings.css";

const DEFAULT_SETTINGS = { musicVolume: 0.38, effectsVolume: 0.82, muted: false };
const ACCEPTED_AUDIO = "audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/aac,audio/webm,.mp3,.wav,.ogg,.m4a,.aac,.webm";

function TrackCard({ title, description, assetKey, asset, busy, previewingUrl, onUpload, onDelete, onPreview, onStopPreview }) {
  const inputId = `audio-file-${assetKey.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const isPreviewing = Boolean(asset?.url && previewingUrl === asset.url);

  const handleChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    onUpload(assetKey, file);
    event.target.value = "";
  };

  return (
    <article className="ba-audio-track-card">
      <div className="ba-audio-track-main">
        <div className="ba-audio-track-icon">
          {assetKey.startsWith("victory") ? <Trophy size={21} /> : assetKey === "drumroll" ? <Drum size={21} /> : assetKey === "ceremony" || assetKey === "voting" ? <Music2 size={21} /> : <PartyPopper size={21} />}
        </div>
        <div className="ba-audio-track-copy">
          <strong>{title}</strong>
          <small>{description}</small>
          <span className={`ba-audio-track-file ${asset ? "has-file" : ""}`}>
            {asset?.fileName || "Sin archivo asignado"}
          </span>
        </div>
      </div>
      <div className="ba-audio-track-actions">
        <input
          id={inputId}
          type="file"
          accept={ACCEPTED_AUDIO}
          className="ba-audio-file-input"
          onChange={handleChange}
        />
        <label className="ba-audio-upload-button" htmlFor={inputId}>
          <Upload size={15} /> {busy ? "Subiendo…" : asset ? "Reemplazar" : "Elegir audio"}
        </label>
        {asset?.url && (
          <>
            <button
              type="button"
              className="ba-audio-icon-button"
              onClick={() => isPreviewing ? onStopPreview() : onPreview(asset)}
              title={isPreviewing ? "Detener vista previa" : "Escuchar pista"}
            >
              {isPreviewing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <button
              type="button"
              className="ba-audio-icon-button danger"
              onClick={() => onDelete(assetKey)}
              title="Eliminar pista"
            >
              <Trash2 size={16} />
            </button>
          </>
        )}
      </div>
    </article>
  );
}

export default function AudioSettings({
  audioConfig,
  busyKey = "",
  statusMessage = "",
  previewingUrl = "",
  onUpload,
  onDelete,
  onSaveSettings,
  onPreview,
  onStopPreview,
  onBackDashboard,
}) {
  const settings = audioConfig?.settings || DEFAULT_SETTINGS;
  const [draft, setDraft] = useState({
    musicVolume: Math.round((settings.musicVolume ?? DEFAULT_SETTINGS.musicVolume) * 100),
    effectsVolume: Math.round((settings.effectsVolume ?? DEFAULT_SETTINGS.effectsVolume) * 100),
    muted: Boolean(settings.muted),
  });

  useEffect(() => {
    setDraft({
      musicVolume: Math.round((settings.musicVolume ?? DEFAULT_SETTINGS.musicVolume) * 100),
      effectsVolume: Math.round((settings.effectsVolume ?? DEFAULT_SETTINGS.effectsVolume) * 100),
      muted: Boolean(settings.muted),
    });
  }, [settings.musicVolume, settings.effectsVolume, settings.muted]);

  const assets = audioConfig?.assets || {};
  const victorySongs = Array.isArray(assets.victorySongs)
    ? assets.victorySongs
    : assets.victory ? [assets.victory] : [];
  const victorySlots = Array.from({ length: 5 }, (_, index) => {
    const slot = index + 1;
    const assetKey = slot === 1 ? "victory" : `victory_${slot}`;
    return { slot, assetKey, asset: victorySongs.find((song) => song.slot === slot) || (!Array.isArray(assets.victorySongs) && slot === 1 ? assets.victory : null) };
  });
  const updateDraft = (key, value) => setDraft((previous) => ({ ...previous, [key]: value }));
  const saveDraft = () => onSaveSettings?.({
    musicVolume: draft.musicVolume / 100,
    effectsVolume: draft.effectsVolume / 100,
    muted: draft.muted,
  });

  return (
    <section className="ba-audio-settings-page">
      <div className="ba-audio-settings-intro">
        <div>
          <span className="eyebrow"><AudioLines size={14} /> IDENTIDAD SONORA</span>
          <h1>Sonido de <span>la ceremonia.</span></h1>
          <p>Asigna música y efectos desde tus propios archivos. El audio se reproduce en la computadora conectada al proyector.</p>
        </div>
        <div className="ba-audio-settings-emblem"><Music2 size={30} /></div>
      </div>

      <div className="panel ba-audio-volume-panel">
        <div className="panel-heading">
          <div>
            <h3>Mezcladora de audio</h3>
            <p>Los niveles de música y efectos se guardan aquí. El volumen general se ajusta desde el teléfono del director durante la presentación.</p>
          </div>
          <Volume2 size={21} />
        </div>
        <div className="ba-audio-volume-grid">
          <label className="ba-audio-range-field">
            <span><strong>Música</strong><b>{draft.musicVolume}%</b></span>
            <input type="range" min="0" max="100" value={draft.musicVolume} onChange={(event) => updateDraft("musicVolume", Number(event.target.value))} />
            <small>Música general, suspenso y victoria.</small>
          </label>
          <label className="ba-audio-range-field">
            <span><strong>Efectos</strong><b>{draft.effectsVolume}%</b></span>
            <input type="range" min="0" max="100" value={draft.effectsVolume} onChange={(event) => updateDraft("effectsVolume", Number(event.target.value))} />
            <small>Redobles, aplausos y silbidos.</small>
          </label>
        </div>
        <div className="ba-audio-settings-actions">
          <button type="button" className={`ba-audio-mute-button ${draft.muted ? "muted" : ""}`} onClick={() => updateDraft("muted", !draft.muted)}>
            {draft.muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
            {draft.muted ? "Audio silenciado" : "Silenciar audio"}
          </button>
          <button type="button" className="presentation-button" onClick={saveDraft}>
            <CheckCircle2 size={17} /> Guardar configuración
          </button>
        </div>
      </div>

      <div className="ba-audio-section-heading">
        <div>
          <h2>Ambientes musicales</h2>
          <p>Solo utilizaremos dos pistas generales: una para la ceremonia y otra independiente para los 20 segundos de votación.</p>
        </div>
      </div>
      <div className="ba-audio-track-list">
        <TrackCard title="Música general de ceremonia" description="Acompaña la bienvenida, las categorías, la presentación de nominados y los momentos entre votaciones." assetKey="ceremony" asset={assets.ceremony} busy={busyKey === "ceremony"} previewingUrl={previewingUrl} onUpload={onUpload} onDelete={onDelete} onPreview={onPreview} onStopPreview={onStopPreview} />
        <TrackCard title="Música de suspenso para votaciones" description="Suena en repetición durante los 20 segundos de votación. Reemplaza temporalmente la música general." assetKey="voting" asset={assets.voting} busy={busyKey === "voting"} previewingUrl={previewingUrl} onUpload={onUpload} onDelete={onDelete} onPreview={onPreview} onStopPreview={onStopPreview} />
      </div>

      <div className="ba-audio-section-heading">
        <div>
          <h2>Cuenta regresiva y victoria · {victorySongs.length}/5 canciones</h2>
          <p>Durante los tres segundos previos solo se escuchan los redobles. Al revelar al ganador, se elige una canción al azar y comienza junto con los efectos de celebración. Puedes cargar hasta cinco canciones.</p>
        </div>
      </div>
      <div className="ba-audio-track-list">
        <TrackCard title="Redobles de tambores" description="Único sonido durante la cuenta regresiva de tres segundos." assetKey="drumroll" asset={assets.drumroll} busy={busyKey === "drumroll"} previewingUrl={previewingUrl} onUpload={onUpload} onDelete={onDelete} onPreview={onPreview} onStopPreview={onStopPreview} />
        {victorySlots.map(({ slot, assetKey, asset }) => (
          <TrackCard
            key={assetKey}
            title={`Canción de victoria ${slot}`}
            description={slot === 1 ? "Primera canción disponible para la revelación aleatoria." : "Se elegirá aleatoriamente junto con las demás canciones cargadas."}
            assetKey={assetKey}
            asset={asset}
            busy={busyKey === assetKey}
            previewingUrl={previewingUrl}
            onUpload={onUpload}
            onDelete={onDelete}
            onPreview={onPreview}
            onStopPreview={onStopPreview}
          />
        ))}
        <TrackCard title="Aplausos" description="Efecto simultáneo a la revelación del ganador." assetKey="applause" asset={assets.applause} busy={busyKey === "applause"} previewingUrl={previewingUrl} onUpload={onUpload} onDelete={onDelete} onPreview={onPreview} onStopPreview={onStopPreview} />
        <TrackCard title="Silbidos" description="Efecto simultáneo a la revelación del ganador." assetKey="whistles" asset={assets.whistles} busy={busyKey === "whistles"} previewingUrl={previewingUrl} onUpload={onUpload} onDelete={onDelete} onPreview={onPreview} onStopPreview={onStopPreview} />
      </div>

      <div className="ba-audio-format-note">
        <strong>Formatos compatibles</strong>
        <span>MP3, WAV, OGG, M4A, AAC y WebM. Máximo 18 MB por archivo. Los archivos se conservan en el almacenamiento local de Mizuki Software.</span>
      </div>
      {statusMessage && <p className="ba-audio-status-message">{statusMessage}</p>}
      <button type="button" className="back-dashboard-button" onClick={onBackDashboard}>Volver al dashboard</button>
    </section>
  );
}
