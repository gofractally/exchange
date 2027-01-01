export function bytes(data: any) {
  if (data instanceof Uint8Array) return data
  if (typeof data === 'string' && /^(?:[0-9a-f]{2})+$/i.test(data))
    return Uint8Array.from(data.match(/../g)!, (x) => parseInt(x, 16))
  throw Error('Expected binary data')
}
export const randomID = () =>
  crypto.getRandomValues(new BigUint64Array(1))[0].toString()
