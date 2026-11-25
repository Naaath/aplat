// oxlint-disable-next-line no-console
console.log('linted')
// eslint-disable-next-line no-console
console.log('linted')
// @ts-ignore
export const a: number = 'a'
// @ts-expect-error
export const b: number = 'b'
