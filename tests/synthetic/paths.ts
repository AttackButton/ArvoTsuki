import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

// Generate only the samples requested by this worker. Tests unrelated to
// playback need neither FFmpeg nor external media files.
export function mediaPath(sample: string) {
  const root = process.env.ARVOTSUKI_TEST_MEDIA
  if (!root) throw Error('Missing test media directory. Run the suite with its global setup.')
  const folder = join(root, String(process.pid))
  const file = join(folder, basename(sample))
  if (!existsSync(file)) {
    mkdirSync(folder, { recursive: true })
    if (sample === 'duas-paginas.pdf') writeFileSync(file, orbitPages(), 'ascii')
    else {
      const clip = clips.get(sample)
      if (!clip) throw Error('Unknown media sample: ' + sample)
      encode(file, clip.frequency, clip.codec)
    }
  }
  return file
}

// The orbits and labels are vector drawing commands. Keep the 200 x 140 pt
// coordinate system for annotation export and the coloured centres at (100, 28).
function orbitPages() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [4 0 R 6 0 R] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (const page of [1, 2]) {
    const ink = page === 1 ? '1 0 0' : '0 0 1'
    const x = page === 1 ? 46 : 154
    const contents = [
      '0.12 0.18 0.30 rg',
      `BT /Label 18 Tf 24 93 Td (Orbita ${page}) Tj ET`,
      '0.45 0.61 0.78 RG 1 w',
      '29 28 m 29 52 171 52 171 28 c 171 4 29 4 29 28 c S',
      '0.18 0.48 0.46 rg',
      `${x - 3} 37 6 6 re f`,
      `${ink} rg`,
      '90 28 m 90 41 110 41 110 28 c 110 15 90 15 90 28 c f',
    ].join('\n') + '\n'
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 140] ' +
        `/Resources << /Font << /Label 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${contents.length} >>\nstream\n${contents}endstream`,
    )
  }
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((obj, index) => {
    const position = pdf.length
    pdf += `${index + 1} 0 obj\n${obj}\nendobj\n`
    return String(position).padStart(10, '0') + ' 00000 n \n'
  })
  const size = offsets.length + 1
  const footer = `xref\n0 ${size}\n0000000000 65535 f \n${offsets.join('')}` +
    `trailer\n<< /Root 1 0 R /Size ${size} >>\nstartxref\n${pdf.length}\n%%EOF\n`
  return pdf + footer
}

const clips = new Map<string, { frequency: number; codec?: string }>([
  ['playback/audio.m4a', { frequency: 293 }],
  ['playback/audio.mp3', { frequency: 392 }],
  ['playback/video.mp4', { frequency: 330, codec: 'libx264' }],
  ['playback/video.mkv', { frequency: 349, codec: 'libx264' }],
  ['playback/legacy-video.mkv', { frequency: 494, codec: 'mpeg4' }],
  ['playback/high10.mkv', { frequency: 523, codec: 'libx264' }],
  ['playback/video.webm', { frequency: 587, codec: 'libvpx-vp9' }],
])

// A marker slides across a small dial. High 10 needs B-frames to exercise
// presentation order. The other clips step by precisely 250 ms per frame.
function encode(file: string, frequency: number, codec?: string) {
  const name = basename(file)
  const high = name === 'high10.mkv'
  const webm = name.endsWith('.webm')
  const length = high ? 3 : 2.5
  const rate = webm ? 48000 : high ? 16000 : 24000
  const background = high ? '0xd73741:s=96x72:r=24' : '0x143655:s=64x48:r=4'
  const tone = `sine=frequency=${frequency}:sample_rate=${rate}:duration=${length}`
  const video = [
    '-f', 'lavfi', '-i', `color=c=${background}:d=${length}`,
    '-f', 'lavfi', '-i', `color=c=0xf4c055:s=6x6:r=${high ? 24 : 4}:d=${length}`,
    '-filter_complex', '[0:v]drawbox=x=4:y=ih-12:w=iw-8:h=2:c=white:t=fill[base];' +
      `[base][1:v]overlay=x=4+(W-14)*t/${length}:y=H-14,format=${high ? 'yuv420p10le' : 'yuv420p'}`,
  ]
  const audio = name.endsWith('.mp3') ? 'libmp3lame' : webm ? 'libopus' : 'aac'
  const args = [
    '-v', 'error', '-nostdin', '-y', ...(codec ? video : []), '-f', 'lavfi', '-i', tone,
    '-map_metadata', '-1', '-fflags', '+bitexact', '-threads', '1', '-avoid_negative_ts', 'disabled',
    ...(codec ? ['-flags:v', '+bitexact', '-c:v', codec] : []),
    ...(codec === 'libx264' ? ['-profile:v', high ? 'high10' : 'baseline', '-bsf:v', 'filter_units=remove_types=6'] : []),
    '-flags:a', '+bitexact', '-c:a', audio, '-b:a', '24k', file,
  ]
  try {
    execFileSync('ffmpeg', args, { windowsHide: true, stdio: 'inherit' })
  } catch (cause) {
    throw Error('Generating ' + name + ' requires FFmpeg with the media codecs listed in CONTRIBUTING.md.', { cause })
  }
}
