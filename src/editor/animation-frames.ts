// Ask for one source timestamp when a bookmark is ahead of playback. Reading
// the frame separately leaves the live decoder, speed and current canvas alone.
export async function animationFrameTime(blob: Blob, frame: number) {
  const data = await blob.arrayBuffer()
  const decoder = new ImageDecoder({ data, type: blob.type, preferAnimation: true, transfer: [data] })
  try {
    await decoder.tracks.ready
    const { image } = await decoder.decode({ frameIndex: frame - 1 })
    try { return image.timestamp / 1_000_000 }
    finally { image.close() }
  } finally { decoder.close() }
}

// An animated <img> doesn't expose its current frame or a pause operation.
// Keep it as the editor's sizing / selection target and paint the decoded
// frame over its exact bounds. No decoded images are retained between draws.
export function animationFrames(img: HTMLImageElement, blob: Blob, failed: () => void, ended: () => void,
  changed: () => void = () => {}) {
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  const context = canvas.getContext('2d')!
  img.after(canvas)
  let decoder: ImageDecoder | undefined
  let disposed = false
  let visible = false
  let paused = false
  let decoding = false
  let frame = -1
  let total = 0
  let repetitions = 0
  let rate = 1
  let remaining = 0
  let deadline = 0
  let timer: number | undefined
  let idle: number | undefined

  // Source milliseconds, independent of speed. Each decoded duration adds
  // one boundary. The final boundary is the length of a full cycle.
  const offsets = [0]
  let requested: number | undefined
  let seekTime: number | undefined
  const steps: (1 | -1)[] = []
  const moving = () => requested !== undefined || seekTime !== undefined || steps.length > 0

  function target() {
    // A web source can have been replaced with a shorter animation.
    if (requested !== undefined) requested = Math.min(requested, total - 1)
    if (seekTime !== undefined) {
      const known = offsets.length - 1
      // Only decode as far as needed to locate this time in a variable-rate GIF/WebP.
      if (known < total && seekTime >= offsets[known]) return known
      let low = 0, high = known
      while (low + 1 < high) {
        const middle = Math.floor((low + high) / 2)
        if (offsets[middle] <= seekTime) low = middle
        else high = middle
      }
      requested = low
    }
    for (const direction of steps) {
      seekTime = undefined
      const from = requested ?? Math.max(0, frame)
      requested = Math.max(0, Math.min(total - 1, from + direction))
    }
    steps.length = 0
    return requested
  }

  function stopClock() {
    if (timer === undefined) return
    window.clearTimeout(timer)
    timer = undefined
    remaining = Math.max(0, deadline - performance.now()) * rate
  }

  function release() {
    window.clearTimeout(idle)
    idle = undefined
    decoder?.close()
    decoder = undefined
  }

  function schedule() {
    if (disposed || decoding || timer !== undefined) return
    if (!visible) return release()
    if (paused && frame !== -1 && !moving()) {
      // Keep the decoder warm for a burst of steps, not for an entire pause.
      if (decoder && idle === undefined) idle = window.setTimeout(release, 1000)
      return
    }
    window.clearTimeout(idle)
    idle = undefined
    if (frame === -1 || moving()) void advance()
    else {
      const delay = Math.max(1, remaining / rate)
      deadline = performance.now() + delay
      timer = window.setTimeout(() => {
        timer = undefined
        remaining = 0
        void advance()
      }, delay)
    }
  }

  async function advance() {
    decoding = true
    try {
      if (!decoder) {
        const data = await blob.arrayBuffer()
        if (disposed || !visible) return
        decoder = new ImageDecoder({ data, type: blob.type, preferAnimation: true, transfer: [data] })
        await decoder.tracks.ready
      }
      if (disposed || !visible || (paused && frame !== -1 && !moving())) return
      const track = decoder.tracks.selectedTrack!
      total = track.frameCount
      const desired = target()
      const index = Math.min(desired ?? (frame + 1) % total, offsets.length - 1)
      if (desired === undefined && index === 0 && frame !== -1 && repetitions >= track.repetitionCount) {
        repetitions = -1
        paused = true
        ended()
        return
      }
      const start = performance.now()
      const { image } = await decoder.decode({ frameIndex: index })
      try {
        if (disposed) return
        const duration = (image.duration || 100000) / 1000
        if (index === offsets.length - 1) offsets.push(offsets[index] + duration)
        // Pausing, stepping or seeking during decode may supersede the result.
        // Remember its duration without flashing an unwanted frame.
        if (!visible) return
        const latest = target()
        if (latest !== undefined ? latest !== index : paused && frame !== -1) return
        const initial = frame === -1
        if (initial) {
          const scale = Math.min(1, 2048 / Math.max(image.displayWidth, image.displayHeight))
          canvas.width = Math.max(1, Math.round(image.displayWidth * scale))
          canvas.height = Math.max(1, Math.round(image.displayHeight * scale))
          context.globalCompositeOperation = 'copy'
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        if (!initial && index === 0 && latest === undefined) repetitions++
        if (latest !== undefined && repetitions < 0) repetitions = 0
        const elapsed = latest !== undefined || initial ? 0 : (performance.now() - start) * rate
        remaining = seekTime !== undefined && seekTime < offsets[index + 1]
          ? offsets[index + 1] - seekTime : Math.max(0, duration - elapsed)
        requested = seekTime = undefined
        frame = index
        changed()
      } finally { image.close() }
    } catch {
      if (!disposed) {
        // A corrupt or unsupported source must not start a decoding retry loop.
        visible = false
        failed()
      }
    } finally {
      decoding = false
      schedule()
    }
  }

  // Hidden tabs, folded headings and offscreen images should not consume
  // a decoder. Keep the last canvas and the pending destination for return.
  const observer = new IntersectionObserver(entries => {
    visible = entries[entries.length - 1].isIntersecting
    if (!visible) stopClock()
    schedule()
  })
  observer.observe(img)
  return {
    state() {
      return { frame: frame === -1 ? undefined : frame + 1, total: total || undefined,
        seconds: (offsets[frame] ?? 0) / 1000, pending: frame === -1 || moving() }
    },
    secondsAt(number: number) {
      const offset = offsets[number - 1]
      if (offset !== undefined) return offset / 1000
    },
    setPaused(value: boolean) {
      if (value === paused) return
      paused = value
      if (paused) stopClock()
      schedule()
    },
    setRate(value: number) {
      if (value === rate || !Number.isFinite(value) || value < .1 || value > 4) return
      stopClock()
      rate = value
      schedule()
    },
    step(direction: 1 | -1) {
      stopClock()
      paused = true
      steps.push(direction)
      schedule()
    },
    seek(seconds: number) {
      if (!Number.isFinite(seconds) || seconds < 0) return
      stopClock()
      paused = true
      steps.length = 0
      requested = undefined
      // A displayed millisecond boundary (e.g. 1.001) must round-trip via seconds.
      seekTime = Math.round(seconds * 1_000_000) / 1000
      schedule()
    },
    seekFrame(number: number) {
      if (!Number.isSafeInteger(number) || number < 1) return
      stopClock()
      paused = true
      steps.length = 0
      seekTime = undefined
      requested = number - 1
      schedule()
    },
    destroy() {
      disposed = true
      stopClock()
      observer.disconnect()
      release()
      canvas.remove()
    },
  }
}
