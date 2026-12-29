export const icons = {
  mint: '민트 마스코트',
  classic: '클래식',
  cafe: '카페',
  glass: '글래스',
}
export type AppIcon = keyof typeof icons
export const iconIds = Object.keys(icons) as AppIcon[]
export const defaultIcon: AppIcon = 'mint'
export const iconFile = (id: AppIcon, size: 180|192|512) => `icons/${id}-${size}.png`
export const manifestFile = (id: AppIcon) => id === defaultIcon ? 'manifest.webmanifest' : `manifest-${id}.webmanifest`
export const installPath = (id: AppIcon) => `install/${id}/`
