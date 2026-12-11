import { useEffect, useState } from "react";
import { Award, Building2, CheckCircle2, ImagePlus, RotateCcw, Save, Sparkles, Trash2 } from "lucide-react";
import "./ceremony-identity-settings.css";

const DEFAULT_SETTINGS = {
  awardsName: "Bienestar Awards",
  organization: "",
  tagline: "Una noche para celebrar lo mejor.",
  primaryColor: "#D8B66D",
  secondaryColor: "#F2D99B",
  backgroundColor: "#11100D",
  logoUrl: "",
};

const MAX_LOGO_BYTES = 1024 * 1024;

export default function CeremonyIdentitySettings({
  settings,
  statusMessage = "",
  onSave,
  onBackDashboard,
}) {
  const current = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const [draft, setDraft] = useState(current);
  const [logoDataUrl, setLogoDataUrl] = useState("");
  const [removeLogo, setRemoveLogo] = useState(false);
  const [localError, setLocalError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft({ ...DEFAULT_SETTINGS, ...(settings || {}) });
    setLogoDataUrl("");
    setRemoveLogo(false);
    setSaving(false);
  }, [settings]);

  const update = (key, value) => setDraft((previous) => ({ ...previous, [key]: value }));

  const handleLogoChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const allowedTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      setLocalError("El logotipo debe ser PNG, JPG o WebP.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setLocalError("El logotipo supera el límite de 1 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setLogoDataUrl(String(reader.result || ""));
      setRemoveLogo(false);
      setLocalError("");
    };
    reader.onerror = () => setLocalError("No se pudo leer la imagen seleccionada.");
    reader.readAsDataURL(file);
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setLocalError("");
    setSaving(true);
    try {
      const result = await onSave?.({
        awardsName: draft.awardsName.trim(),
        organization: draft.organization.trim(),
        tagline: draft.tagline.trim(),
        primaryColor: draft.primaryColor,
        secondaryColor: draft.secondaryColor,
        backgroundColor: draft.backgroundColor,
        logoDataUrl,
        removeLogo: removeLogo && !logoDataUrl,
      });
      if (!result?.success) {
        setLocalError(result?.message || "No se pudo guardar la identidad de la ceremonia.");
        setSaving(false);
      }
    } catch (error) {
      setLocalError(error?.message || "Ocurrió un error al guardar los cambios.");
      setSaving(false);
    }
  };

  const previewLogo = logoDataUrl || (!removeLogo ? current.logoUrl : "");

  return (
    <section className="ba-identity-settings-page">
      <div className="ba-identity-settings-intro">
        <div>
          <span className="eyebrow"><Sparkles size={14} /> PERSONALIZACIÓN DEL EVENTO</span>
          <h1>Identidad de <span>la ceremonia.</span></h1>
          <p>Award Simulator es el programa. Aquí puedes personalizar el nombre y la apariencia de cada premiación.</p>
        </div>
        <div className="ba-identity-settings-emblem"><Award size={30} /></div>
      </div>

      <form className="panel ba-identity-form" onSubmit={handleSave}>
        <div className="panel-heading">
          <div>
            <h3>Nombre e información</h3>
            <p>Estos datos aparecerán en la presentación y en los teléfonos conectados.</p>
          </div>
          <Building2 size={21} />
        </div>

        <div className="ba-identity-fields">
          <label className="ba-identity-field ba-identity-field-wide">
            <span>Nombre de los premios</span>
            <input
              type="text"
              value={draft.awardsName}
              maxLength={80}
              required
              placeholder="Ej. Bienestar Awards"
              onChange={(event) => update("awardsName", event.target.value)}
            />
            <small>Es el nombre principal que verá el público.</small>
          </label>

          <label className="ba-identity-field">
            <span>Organización <em>Opcional</em></span>
            <input
              type="text"
              value={draft.organization}
              maxLength={80}
              placeholder="Ej. Mi empresa o comunidad"
              onChange={(event) => update("organization", event.target.value)}
            />
          </label>

          <label className="ba-identity-field">
            <span>Eslogan o subtítulo</span>
            <input
              type="text"
              value={draft.tagline}
              maxLength={160}
              placeholder="Una noche para celebrar lo mejor."
              onChange={(event) => update("tagline", event.target.value)}
            />
          </label>
        </div>

        <div className="ba-identity-section-heading">
          <div>
            <h3>Logotipo del evento</h3>
            <p>Usa una imagen PNG, JPG o WebP de máximo 1 MB.</p>
          </div>
        </div>
        <div className="ba-identity-logo-row">
          <div className="ba-identity-logo-preview">
            {previewLogo ? <img src={previewLogo} alt="Vista previa del logotipo" /> : <Award size={34} />}
          </div>
          <div className="ba-identity-logo-actions">
            <label className="ba-identity-upload-button">
              <ImagePlus size={16} /> {previewLogo ? "Cambiar logotipo" : "Subir logotipo"}
              <input type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" onChange={handleLogoChange} />
            </label>
            {previewLogo && (
              <button type="button" className="ba-identity-remove-button" onClick={() => { setLogoDataUrl(""); setRemoveLogo(true); setLocalError(""); }}>
                <Trash2 size={15} /> Quitar logotipo
              </button>
            )}
          </div>
        </div>

        <div className="ba-identity-section-heading">
          <div>
            <h3>Colores de la ceremonia</h3>
            <p>Se aplican a los detalles gráficos de la presentación y las pantallas móviles.</p>
          </div>
        </div>
        <div className="ba-identity-colors">
          <label className="ba-identity-color-field">
            <span>Color principal</span>
            <div><input type="color" value={draft.primaryColor} onChange={(event) => update("primaryColor", event.target.value)} /><code>{draft.primaryColor.toUpperCase()}</code></div>
          </label>
          <label className="ba-identity-color-field">
            <span>Color secundario</span>
            <div><input type="color" value={draft.secondaryColor} onChange={(event) => update("secondaryColor", event.target.value)} /><code>{draft.secondaryColor.toUpperCase()}</code></div>
          </label>
          <label className="ba-identity-color-field">
            <span>Fondo</span>
            <div><input type="color" value={draft.backgroundColor} onChange={(event) => update("backgroundColor", event.target.value)} /><code>{draft.backgroundColor.toUpperCase()}</code></div>
          </label>
        </div>

        <div className="ba-identity-live-preview" style={{ "--preview-primary": draft.primaryColor, "--preview-secondary": draft.secondaryColor, "--preview-background": draft.backgroundColor }}>
          <span>VISTA PREVIA</span>
          <div className="ba-identity-live-preview-brand">
            {previewLogo ? <img src={previewLogo} alt="" /> : <Award size={22} />}
            <strong>{draft.awardsName.trim() || "Nombre de los premios"}</strong>
          </div>
          {draft.organization.trim() && <small>{draft.organization}</small>}
          <p>{draft.tagline.trim() || "Eslogan de la ceremonia"}</p>
        </div>

        {(localError || statusMessage) && (
          <p className={`ba-identity-status ${localError ? "error" : ""}`}>{localError || statusMessage}</p>
        )}

        <div className="ba-identity-actions">
          <button type="button" className="ba-identity-reset-button" onClick={() => { setDraft({ ...DEFAULT_SETTINGS, awardsName: "Bienestar Awards" }); setLogoDataUrl(""); setRemoveLogo(Boolean(current.logoUrl)); setLocalError(""); }}>
            <RotateCcw size={15} /> Restaurar valores iniciales
          </button>
          <button type="submit" className="presentation-button" disabled={saving}>
            <Save size={17} /> {saving ? "Guardando…" : "Guardar identidad"}
          </button>
        </div>
      </form>

      <div className="ba-identity-product-note">
        <CheckCircle2 size={17} />
        <span>El nombre de la aplicación seguirá siendo <strong>Award Simulator</strong>. La identidad que configures aquí corresponde únicamente a la ceremonia.</span>
      </div>
      <button type="button" className="back-dashboard-button" onClick={onBackDashboard}>Volver al dashboard</button>
    </section>
  );
}
