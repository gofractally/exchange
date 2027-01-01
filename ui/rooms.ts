import type { openRoom } from '@psibase/common-lib'

export async function roomOpener(): Promise<typeof openRoom | undefined> {
  const module = '/common/common-lib.js'
  try {
    return (await import(module)).openRoom
  } catch {
    return undefined
  }
}
