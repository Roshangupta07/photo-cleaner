import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Image as ImageIcon,
  LoaderCircle,
  RefreshCw,
  ScanSearch,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  analysePhotos,
  findDuplicateGroups,
  formatBytes,
  scanDirectory,
} from "./imageScanner";

const supportsFolderPicker = typeof window !== "undefined" && "showDirectoryPicker" in window;

function PhotoCard({ photo, selected, onToggle, keep = false }) {
  const [preview, setPreview] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(photo.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo.file]);

  return (
    <button
      className={`photo-card ${selected ? "selected" : ""} ${keep ? "keep-card" : ""}`}
      onClick={onToggle}
      type="button"
      title={photo.path}
    >
      <div className="photo-preview">
        {preview ? (photo.isVideo ? <video src={preview} muted playsInline preload="metadata" /> : <img src={preview} alt={photo.name} />) : <div className="preview-placeholder" />}
        <span className={`selection-mark ${selected || keep ? "visible" : ""}`}>
          {keep ? <Check size={14} /> : selected ? <Check size={14} /> : null}
        </span>
        {keep && <span className="keep-label">KEEP</span>}
      </div>
      <span className="photo-name">{photo.name}</span>
      <span className="photo-meta">{formatBytes(photo.size)}</span>
    </button>
  );
}

export default function App() {
  const [directory, setDirectory] = useState(null);
  const [folderName, setFolderName] = useState("");
  const [photos, setPhotos] = useState([]);
  const [groups, setGroups] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [status, setStatus] = useState("idle");
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState(() => new Set());
  const [showSimilar, setShowSimilar] = useState(true);
  const [busy, setBusy] = useState(false);

  const exactCount = groups.filter((group) => group.type === "exact").length;
  const similarCount = groups.filter((group) => group.type === "similar").length;
  const selectedBytes = useMemo(
    () => photos.filter((photo) => selected.has(photo.id)).reduce((sum, photo) => sum + photo.size, 0),
    [photos, selected]
  );

  async function chooseFolder() {
    if (!supportsFolderPicker) {
      setMessage("Folder access needs Chrome or Edge on a desktop computer.");
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: "readwrite" });
      setDirectory(handle);
      setFolderName(handle.name);
      setPhotos([]);
      setGroups([]);
      setSelected(new Set());
      setStatus("idle");
      setMessage("");
    } catch (error) {
      if (error.name !== "AbortError") setMessage("Could not open that folder. Please try again.");
    }
  }

  async function startScan() {
    if (!directory || busy) return;
    setBusy(true);
    setStatus("scanning");
    setMessage("");
    setGroups([]);
    setSelected(new Set());
    try {
      const found = await scanDirectory(directory, (count) =>
        setProgress({ current: count, total: 0 })
      );
      setProgress({ current: 0, total: found.length });
      const analysed = await analysePhotos(found, (current, total) =>
        setProgress({ current, total })
      );
      const duplicateGroups = findDuplicateGroups(analysed);
      setPhotos(analysed);
      setGroups(duplicateGroups);
      setExpanded(new Set(duplicateGroups.map((group) => group.id)));
      setStatus("done");
      const failed = analysed.filter((photo) => photo.analysisError).length;
      setMessage(
        duplicateGroups.length
          ? `Scan complete. Found ${duplicateGroups.length} duplicate groups.${failed ? ` ${failed} image(s) could not be analysed.` : ""}`
          : `Scan complete. No duplicates found in ${analysed.length} photos.${failed ? ` ${failed} image(s) could not be analysed.` : ""}`
      );
    } catch (error) {
      setStatus("idle");
      setMessage("The folder could not be scanned. Check folder permissions and try again.");
    } finally {
      setBusy(false);
    }
  }

  function toggleSelected(id) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectExtras(group) {
    const keepId = group.photos[0].id;
    setSelected((previous) => {
      const next = new Set(previous);
      group.photos.slice(1).forEach((photo) => next.add(photo.id));
      next.delete(keepId);
      return next;
    });
  }

  function keepOnly(photoId, group) {
    setSelected((previous) => {
      const next = new Set(previous);
      group.photos.forEach((photo) => {
        if (photo.id === photoId) next.delete(photo.id);
        else next.add(photo.id);
      });
      return next;
    });
  }

  async function deleteSelected() {
    if (!directory || selected.size === 0 || busy) return;
    const count = selected.size;
    const confirmed = window.confirm(
      `Permanently delete ${count} selected file(s)? This cannot be undone. Make sure you have a backup.`
    );
    if (!confirmed) return;
    setBusy(true);
    try {
      const toDelete = photos.filter((photo) => selected.has(photo.id));
      for (const photo of toDelete) {
        await photo.parentHandle.removeEntry(photo.entryName);
      }
      const remaining = photos.filter((photo) => !selected.has(photo.id));
      const updatedGroups = findDuplicateGroups(remaining);
      setPhotos(remaining);
      setGroups(updatedGroups);
      setSelected(new Set());
      setExpanded(new Set(updatedGroups.map((group) => group.id)));
      setMessage(`Deleted ${toDelete.length} file(s).`);
    } catch (error) {
      setMessage("Some files could not be deleted. Check folder permissions and scan again.");
    } finally {
      setBusy(false);
    }
  }

  const visibleGroups = groups.filter((group) => showSimilar || group.type === "exact");

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" onClick={(event) => event.preventDefault()}>
          <span className="brand-icon"><ImageIcon size={20} /></span>
          <span>Photo Cleaner</span>
        </a>
        <span className="privacy-note"><ShieldCheck size={15} /> Photos stay on your device</span>
      </header>

      <section className="hero">
        <div className="eyebrow"><ScanSearch size={14} /> PHOTO & VIDEO CLEANUP</div>
        <h1>Find duplicate media.<br /><span>Keep your memories tidy.</span></h1>
        <p>Choose a folder, scan photos and videos, and remove the copies you don't need.</p>
      </section>

      <section className="workspace">
        <div className="folder-panel">
          <div className="folder-copy">
            <div className="folder-icon"><FolderOpen size={23} /></div>
            <div>
              <strong>{folderName || "Choose a media folder"}</strong>
              <span>{folderName ? "Folder selected on this device" : "Your photos are never uploaded."}</span>
            </div>
          </div>
          <button className="button button-secondary" onClick={chooseFolder} disabled={busy}>
            <FolderOpen size={16} /> Choose folder
          </button>
        </div>

        {!supportsFolderPicker && (
          <div className="notice"><AlertTriangle size={17} /> Use Chrome or Edge on desktop to select and delete files.</div>
        )}

        <div className="scan-row">
          <div className="scan-explainer">
            <strong>Find duplicate photos and videos</strong>
            <span>Exact copies and visually similar images or video clips.</span>
          </div>
          <button className="button button-primary" onClick={startScan} disabled={!directory || busy}>
            {busy ? <LoaderCircle className="spin" size={17} /> : <ScanSearch size={17} />}
            {busy ? "Scanning..." : "Scan photos & videos"}
          </button>
        </div>

        {busy && (
          <div className="progress-wrap">
            <div className="progress-label">
              <span>{status === "scanning" && progress.total === 0 ? "Reading folder..." : "Analysing photos and videos..."}</span>
              <span>{progress.total ? `${progress.current} / ${progress.total}` : progress.current ? `${progress.current} found` : ""}</span>
            </div>
            <div className="progress-track"><div className="progress-fill" style={{ width: progress.total ? `${(progress.current / progress.total) * 100}%` : "12%" }} /></div>
          </div>
        )}

        {message && <div className="message" role="status">{message}</div>}

        {status === "done" && (
          <>
            <div className="stats-grid">
              <div className="stat-card"><span>Media scanned</span><strong>{photos.length}</strong></div>
              <div className="stat-card"><span>Exact groups</span><strong>{exactCount}</strong></div>
              <div className="stat-card"><span>Similar groups</span><strong>{similarCount}</strong></div>
              <div className="stat-card"><span>Selected to delete</span><strong>{selected.size}</strong></div>
            </div>

            <div className="results-heading">
              <div><h2>Review duplicates</h2><p>Choose the photos you want to delete. Keep at least one in each group.</p></div>
              <label className="filter-toggle">
                <input type="checkbox" checked={showSimilar} onChange={(event) => setShowSimilar(event.target.checked)} />
                Include similar photos
              </label>
            </div>

            {visibleGroups.length === 0 ? (
              <div className="empty-results"><CheckCircle2 size={30} /><strong>You're all clear!</strong><span>No matching groups in this view.</span></div>
            ) : (
              <div className="groups-list">
                {visibleGroups.map((group) => {
                  const isExpanded = expanded.has(group.id);
                  return (
                    <section className="group-card" key={group.id}>
                      <div className="group-header">
                        <div className="group-title">
                          <span className={`group-dot ${group.type}`} />
                          <div><strong>{group.type === "exact" ? "Exact duplicates" : "Similar-looking photos"}</strong><span>{group.photos.length} photos · {formatBytes(group.photos.reduce((sum, photo) => sum + photo.size, 0))} total</span></div>
                        </div>
                        <div className="group-actions">
                          <button className="text-button" onClick={() => selectExtras(group)}>Select copies</button>
                          <button className="icon-button" aria-label={isExpanded ? "Collapse group" : "Expand group"} onClick={() => setExpanded((old) => { const next = new Set(old); isExpanded ? next.delete(group.id) : next.add(group.id); return next; })}>
                            {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                          </button>
                        </div>
                      </div>
                      {isExpanded && (
                        <div className="photo-grid">
                          {group.photos.map((photo, index) => (
                            <div className="photo-wrap" key={photo.id}>
                              <PhotoCard
                                photo={photo}
                                selected={selected.has(photo.id)}
                                keep={!selected.has(photo.id) && index === 0}
                                onToggle={() => toggleSelected(photo.id)}
                              />
                              <button className="keep-link" onClick={() => keepOnly(photo.id, group)}>Keep this one</button>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}

            <div className="bottom-actions">
              <div><strong>{selected.size} selected</strong><span>{formatBytes(selectedBytes)} to free up</span></div>
              <button className="button button-danger" onClick={deleteSelected} disabled={!selected.size || busy}>
                <Trash2 size={16} /> Delete selected
              </button>
            </div>
          </>
        )}
      </section>

      <footer className="footer">
        <span><ShieldCheck size={14} /> Private by design — scanning happens in your browser.</span>
        <span>Photo Cleaner</span>
      </footer>
    </main>
  );
}