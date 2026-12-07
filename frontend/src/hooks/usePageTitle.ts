import { useEffect } from "react";

const SITE = "SkillMirror";

/** Sets the browser tab title, so each screen is announced and found by its name. */
export function usePageTitle(title: string | null) {
  useEffect(() => {
    document.title = title ? `${title} · ${SITE}` : `${SITE}: See your career before you choose it`;
  }, [title]);
}
