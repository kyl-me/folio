import { useState } from 'react';
import { FolderOpen, Loader2, Import } from 'lucide-react';
import type { ScannedBookFile } from '@/types';
import { pickBookDirectory, scanDirectoryForBooks, formatError } from '@/services/tauri';
import { useLibraryStore } from '@/stores/libraryStore';
import { useAppStore } from '@/stores/appStore';
import { ModalFrame, formatFileSize, primaryButtonClass, secondaryButtonClass } from './BookDetailModal';

export function ScanFolderModal({ onClose }: { onClose: () => void }) {
  const [directory, setDirectory] = useState('');
  const [files, setFiles] = useState<ScannedBookFile[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState(false);
  const importing = useLibraryStore((s) => s.importing);
  async function scan() {
    setScanning(true);
    try {
      const path = await pickBookDirectory();
      if (!path) return;
      setDirectory(path);
      setScanned(false);
      const discovered = await scanDirectoryForBooks(path);
      setFiles(discovered);
      setSelected(new Set(discovered.map((file) => file.path)));
      setScanned(true);
    } catch (err) { useAppStore.getState().pushToast({ kind: 'error', title: '扫描失败', detail: formatError(err) }); }
    finally { setScanning(false); }
  }
  async function importSelected() {
    try {
      const results = await useLibraryStore.getState().importFromPaths([...selected]);
      const duplicates = results.filter((result) => result.duplicate).length;
      useAppStore.getState().pushToast({ kind: 'success', title: '导入完成', detail: `新增 ${results.length - duplicates} 本，重复 ${duplicates} 本` });
      onClose();
    } catch (err) { useAppStore.getState().pushToast({ kind: 'error', title: '导入失败', detail: formatError(err) }); }
  }
  return <ModalFrame title="扫描文件夹" onClose={onClose} wide>
    <div className="flex items-center gap-3"><button disabled={scanning || importing} onClick={() => { void scan(); }} className={secondaryButtonClass}>{scanning ? <Loader2 size={16} className="animate-spin" /> : <FolderOpen size={16} />}选择文件夹</button><span className="min-w-0 flex-1 truncate text-xs text-[var(--fg-muted)]" title={directory}>{directory || '递归查找文件夹内支持的电子书'}</span></div>
    {scanning ? <div className="py-16 text-center text-sm text-[var(--fg-muted)]">正在扫描…</div> : files.length > 0 && scanned ? <>
      <label className="my-4 flex items-center gap-2 text-xs text-[var(--fg-secondary)]"><input type="checkbox" disabled={importing} checked={selected.size === files.length} onChange={(e) => setSelected(e.target.checked ? new Set(files.map((file) => file.path)) : new Set())} className="accent-[var(--accent)]" />全选 · 已选 {selected.size} / {files.length} 本</label>
      <div className="max-h-90 overflow-y-auto rounded-lg border border-[var(--border-color)]">{files.map((file) => <label key={file.path} className="flex cursor-pointer items-center gap-3 border-b border-[var(--border-color)] px-4 py-3 last:border-0 hover:bg-[var(--bg-elevated)]"><input type="checkbox" disabled={importing} checked={selected.has(file.path)} onChange={(e) => setSelected((current) => { const next = new Set(current); if (e.target.checked) next.add(file.path); else next.delete(file.path); return next; })} className="accent-[var(--accent)]" /><span className="min-w-0 flex-1"><span className="block truncate text-sm">{file.fileName}</span><span className="mt-1 block truncate text-[10px] text-[var(--fg-muted)]" title={file.path}>{file.path}</span></span><span className="text-[10px] text-[var(--fg-muted)]">{file.format}</span><span className="w-18 text-right text-xs text-[var(--fg-secondary)]">{formatFileSize(file.fileSize)}</span></label>)}</div>
    </> : <div className="py-16 text-center text-sm text-[var(--fg-muted)]">{scanned ? '此文件夹中没有支持的电子书' : '支持 EPUB、PDF、MOBI、AZW3、FB2、CBZ、TXT、Markdown、HTML'}</div>}
    <div className="mt-5 flex justify-end gap-2 border-t border-[var(--border-color)] pt-4"><button onClick={onClose} className={secondaryButtonClass}>关闭</button><button disabled={!scanned || selected.size === 0 || importing || scanning} onClick={() => { void importSelected(); }} className={primaryButtonClass}>{importing ? <Loader2 size={16} className="animate-spin" /> : <Import size={16} />}导入所选 {selected.size > 0 && `(${selected.size})`}</button></div>
  </ModalFrame>;
}
