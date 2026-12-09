import { useEffect } from 'react'

// Sets the browser tab title (and what a search result shows) for one screen, and puts the
// previous title back when the screen goes away.
export default function usePageTitle(title) {
  useEffect(() => {
    const previous = document.title
    document.title = title
    return () => {
      document.title = previous
    }
  }, [title])
}
