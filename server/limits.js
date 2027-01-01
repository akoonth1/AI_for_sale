const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

// Tunnels (from this machine) and Render's proxy name the real visitor in a header. Direct visitors could fake it.
export function visitorAddress({ address, headers }, onRender = Boolean(process.env.RENDER)) {
  const cloudflare = headers['cf-connecting-ip']
  const forwarded = headers['x-forwarded-for']?.split(',').at(-1).trim()
  if (onRender) return cloudflare ?? forwarded ?? address
  // Tunnels add the visitor to the end of X-Forwarded-For, but some pass a faked Cloudflare header through.
  if (LOOPBACK.has(address)) return forwarded ?? cloudflare ?? address
  return address
}

/** Allows each key `max` recorded events per time window. */
export function createLimiter(max, windowMs) {
  const counts = new Map()

  function current(key) {
    const entry = counts.get(key)
    return entry && Date.now() < entry.resetAt ? entry : null
  }

  return {
    check(key) {
      if (current(key)?.count >= max) throw new Error('Too many attempts. Wait a few minutes and try again')
    },
    record(key) {
      const entry = current(key)
      if (entry) entry.count += 1
      else counts.set(key, { count: 1, resetAt: Date.now() + windowMs })
    },
    sweep() {
      for (const key of counts.keys()) if (!current(key)) counts.delete(key)
    },
  }
}
