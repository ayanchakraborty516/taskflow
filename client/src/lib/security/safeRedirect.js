/**
 * Validates router redirect targets to prevent Open Redirect attacks while
 * preserving query string and hash fragment on safe same-origin relative paths.
 *
 * @param {Object|string|null|undefined} from
 * @returns {string} Safe relative path (defaults to '/')
 */
export const getSafeRedirectTarget = from => {
  if (!from) return '/';

  let pathname = '';
  let search = '';
  let hash = '';

  if (typeof from === 'string') {
    pathname = from;
  } else if (typeof from === 'object') {
    pathname = from.pathname || '';
    search = typeof from.search === 'string' ? from.search : '';
    hash = typeof from.hash === 'string' ? from.hash : '';
  }

  if (
    typeof pathname !== 'string' ||
    !pathname.startsWith('/') ||
    pathname.startsWith('//') ||
    pathname.includes('\\')
  ) {
    return '/';
  }

  return `${pathname}${search}${hash}`;
};

export default getSafeRedirectTarget;
