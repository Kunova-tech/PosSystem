import { useTranslation } from 'react-i18next'
import type { useTableBackground } from '../hooks/useTableBackground'
import { TableBackgroundCropDialog } from './TableBackgroundCropDialog'
import './TableBackgroundControls.css'

export function TableBackgroundControls({ background }: { background: ReturnType<typeof useTableBackground> }) {
  const { t } = useTranslation()
  return <div className="pos-table-background-controls">
    <label className="pos-table-background-controls__upload" aria-busy={background.busy}>
      {t(background.busy ? 'pos.tableBackgroundUploading' : 'pos.tableBackgroundUpload')}
      <input type="file" accept="image/png,image/jpeg,image/webp" disabled={background.busy} onChange={background.upload} />
    </label>
    {background.image && <button type="button" disabled={background.busy} onClick={background.adjust}>{t('pos.tableBackgroundAdjust', { defaultValue: '调整背景图' })}</button>}
    {background.image && <button type="button" disabled={background.busy} onClick={background.remove}>{t('pos.tableBackgroundRemove')}</button>}
    {background.pending && <TableBackgroundCropDialog source={background.pending} busy={background.busy} error={background.error} onSave={background.saveCrop} onCancel={background.cancelCrop} />}
  </div>
}
