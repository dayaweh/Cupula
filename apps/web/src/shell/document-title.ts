import { useT } from '@cupula/i18n/react';
import { useEffect } from 'react';

export function useDocumentTitle(title: string | null): void {
  const t = useT();
  const appName = t('app.name');
  useEffect(() => {
    document.title = title ? `${title} – ${appName}` : appName;
  }, [title, appName]);
}
