import { useCallback, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'

// The session keeps your room code and token so a refresh or dropped connection gets your seat back.
const SESSION_KEY = 'auction-session'

function loadSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY))
  } catch {
    return null
  }
}

function saveSession(session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session))
}

function clearSession() {
  localStorage.removeItem(SESSION_KEY)
}

export function useRoom() {
  const [connected, setConnected] = useState(false)
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const socketRef = useRef(null)

  useEffect(() => {
    const socket = io({ reconnection: true })
    socketRef.current = socket

    socket.on('connect', () => {
      setConnected(true)
      const session = loadSession()
      if (!session) return

      socket.emit('room:join', session, (result) => {
        if (!result.ok) {
          clearSession()
          setView(null)
          setError(result.error)
        }
      })
    })
    socket.on('disconnect', () => setConnected(false))
    socket.on('room:state', (next) => setView(next))

    return () => socket.disconnect()
  }, [])

  const send = useCallback(
    (event, payload = {}) =>
      new Promise((resolve) => {
        socketRef.current.emit(event, payload, (result) => {
          setError(result.ok ? '' : result.error)
          resolve(result)
        })
      }),
    [],
  )

  const createRoom = useCallback(
    async (name) => {
      const result = await send('room:create', { name })
      if (result.ok) saveSession({ code: result.code, token: result.token, name: name.trim() })
    },
    [send],
  )

  const joinRoom = useCallback(
    async (code, name) => {
      const result = await send('room:join', { code: code.trim().toUpperCase(), name })
      if (result.ok) saveSession({ code: result.code, token: result.token, name: name.trim() })
    },
    [send],
  )

  const leaveRoom = useCallback(async () => {
    const result = await send('room:leave')
    if (!result.ok) return
    clearSession()
    setView(null)
  }, [send])

  return {
    connected,
    view,
    error,
    createRoom,
    joinRoom,
    leaveRoom,
    addBot: (style) => send('room:add-bot', { style }),
    removeBot: () => send('room:remove-bot'),
    takeOver: (seat) => send('room:take-over', { seat }),
    setOpeningRule: (rule) => send('room:opening-rule', { rule }),
    setHideHistory: (hide) => send('room:hide-history', { hide }),
    startGame: () => send('room:start'),
    restartGame: () => send('room:restart'),
    setReady: (ready) => send('room:ready', { ready }),
    bid: (amount) => send('game:bid', { amount }),
    pass: () => send('game:pass'),
    sell: (itemId) => send('game:sell', { itemId }),
  }
}
