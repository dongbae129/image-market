export const MAX_PROFILE_AVATAR_BYTES = 1024 * 1024;

export function profileAvatarSrc(image?: string | null) {
  if (!image) return '/localimages/default-avatar.svg';
  return image.startsWith('/') || /^https?:\/\//i.test(image)
    ? image
    : `/uploads/${image}`;
}
