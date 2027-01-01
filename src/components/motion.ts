/** False when the system asks for reduced motion: animations then wait for their play button. */
export function motionAllowed(): boolean {
  return typeof matchMedia !== 'function' || !matchMedia('(prefers-reduced-motion: reduce)').matches;
}
