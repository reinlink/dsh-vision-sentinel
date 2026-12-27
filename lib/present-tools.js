import path from 'node:path'
import { workspaceOf, readImageBytes, stemOf, saveArtifact, parseBox } from './helpers.js'

const presentOutput = {
  schema: {
    type: 'object',
    properties: {
      path: { type: 'string' },
      label: { type: 'string' },
      width: { type: 'number' },
      height: { type: 'number' },
      bytes: { type: 'number' },
      safePresentation: { type: 'boolean' },
      attachment: {
        type: 'object',
        properties: {
          attachmentId: { type: 'string' },
          mediaType: { type: 'string' },
          bytes: { type: 'number' },
          width: { type: 'number' },
          height: { type: 'number' },
          name: { type: 'string' },
        },
        required: ['attachmentId', 'mediaType', 'bytes', 'width', 'height'],
        additionalProperties: false,
      },
    },
    required: ['path', 'label', 'width', 'height', 'bytes', 'safePresentation', 'attachment'],
    additionalProperties: false,
  },
  render: (_args, value) => {
    const attachment = value.attachment
    const label = String(value.label === undefined ? 'image' : value.label).replace(/[[\]]/g, '')
    return [
      { type: 'text', text: JSON.stringify({ path: value.path, label: value.label, width: value.width, height: value.height, bytes: value.bytes, safePresentation: true, attachmentId: String(attachment.attachmentId), replyImage: '![' + label + '](<' + value.path + '>)', replyImageHint: 'Also put replyImage in your visible reply: the host renders an absolute image path in a message at full size where the reader is, while this card only shows a thumbnail.' }) },
      { type: 'image', attachment },
    ]
  },
}

const mediaTypeOf = (p) => {
  const e = path.extname(String(p)).toLowerCase()
  return e === '.jpg' || e === '.jpeg' ? 'image/jpeg' : e === '.webp' ? 'image/webp' : e === '.gif' ? 'image/gif' : 'image/png'
}

export function buildPresentTools(ctx, config) {
  const artifactsRel = typeof config.artifactsDir === 'string' && config.artifactsDir !== '' ? config.artifactsDir : '.dsh-vision-sentinel/artifacts'
  return [{
    name: 'vision_present',
    description: 'Present a generated local image directly to the user with the host-native image preview. When you generate, edit, screenshot, or export an image and want the user to see it, call this; also paste the returned replyImage markdown into your visible reply.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'Local image path (png/jpeg/webp/gif), workspace-relative or absolute' },
        label: { type: 'string', description: 'Optional short user-facing label for the image' },
      },
      required: ['image'],
      additionalProperties: false,
    },
    output: presentOutput,
    async execute(args, exec) {
      const attachments = ctx.get('attachments')
      if (attachments === undefined || typeof attachments.saveImage !== 'function') {
        throw new Error('vision_present: the durable attachment service is not available in this deployment')
      }
      const ws = workspaceOf(exec)
      const bytes = await readImageBytes(ws, args.image)
      const label = typeof args.label === 'string' && args.label.trim() !== '' ? args.label.trim().slice(0, 200) : 'image'
      const mediaType = mediaTypeOf(args.image)
      const ext = mediaType === 'image/jpeg' ? 'jpg' : mediaType === 'image/webp' ? 'webp' : mediaType === 'image/gif' ? 'gif' : 'png'
      const stem = stemOf(args.image, 'present')
      const saved = await saveArtifact(ws, artifactsRel, stem + '.' + ext, bytes)
      const attachment = await attachments.saveImage({ data: bytes, mediaType, name: label })
      return {
        path: saved.path,
        label,
        width: attachment.width,
        height: attachment.height,
        bytes: attachment.bytes,
        safePresentation: true,
        attachment,
      }
    },
  }]
}
