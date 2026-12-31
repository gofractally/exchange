if (location.pathname === '/sample') {
  const { start } = await import('./app.js')
  start()
} else {
  const { start } = await import('./floor.js')
  await start()
}
