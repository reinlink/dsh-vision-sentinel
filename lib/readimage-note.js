// read_image linkage: after every successful read_image, append a notice with the
// file's TRUE on-disk dimensions so the model can detect pipeline downscaling.
// Non-destructive: uses the host's tools/post-execute additionalContexts channel
// (form:'notice'), never touches the session log.
import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'

const sourceFor = (session) => {
  const version = Number(session && session.header && session.header.version)
  return Number.isInteger(version) && version >= 4
    ? { kind: 'plugin:dsh-vision-sentinel' }
    : { kind: 'plugin', plugin: 'dsh-vision-sentinel' }
}

const NOTE = (w, h, file) => '【vision-sentinel】图像 “' + file + '” 的原始大小为 ' + w + '*' + h + ' 像素（磁盘文件真身尺寸）。若你实际看到的画面与该尺寸不符（被管线降采样/压缩过），说明你拿到的是压缩图：处理原图请用 vision_crop_ratio 按 0..1 分数坐标比例裁切；像素测量请用 vision_measure / vision_read_pixels 直接读文件（不受压缩影响）。'

export function installReadImageNote(ctx) {
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    if (downstream?.kind !== 'accept') return downstream
    if (exec?.name !== 'read_image') return downstream
    if (result && result.isError === true) return downstream
    const fp = exec?.arguments?.file_path
    if (typeof fp !== 'string' || fp.trim() === '') return downstream
    try {
      const session = exec?.agent?.session
      const cwd = session && session.header && typeof session.header.cwd === 'string' && session.header.cwd !== '' ? session.header.cwd : process.cwd()
      const p = path.isAbsolute(fp) ? fp : path.resolve(cwd, fp)
      if (!fs.existsSync(p)) return downstream
      const meta = await sharp(p, { failOn: 'none' }).metadata()
      const w = meta.width ?? 0, h = meta.height ?? 0
      if (!w || !h) return downstream
      const callId = exec.callId === undefined ? 'x' : String(exec.callId)
      const context = {
        role: 'user',
        id: 'vision-sentinel-image-size-note-' + callId,
        content: [{ type: 'text', text: NOTE(w, h, p) }],
        source: {
          ...sourceFor(session),
          form: 'notice',
          summary: 'read_image original-size note',
        },
      }
      return {
        ...downstream,
        additionalContexts: [context, ...(downstream.additionalContexts ?? [])],
      }
    } catch {
      return downstream
    }
  })
}
