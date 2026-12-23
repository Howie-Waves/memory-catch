import type { ReactNode } from 'react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import type { ApiClient } from '@memory-catch/client';
import type { ChatSurface } from '@memory-catch/contract';
import { ChatProvider } from '../features/chat/model/ChatProvider';
import { ApiProvider, defaultApi } from '../shared/api/client';
import { BridgeProvider, type BridgeProviderProps } from '../shared/bridge/BridgeProvider';
import { I18nProvider, useT, type Locale } from '../shared/i18n';
import { SurfaceProvider } from '../shared/lib/surface';
import { AskProvider, ToastProvider } from '../shared/ui';

/** Messages and questions to the user. */
function Dialogues({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <ToastProvider closeLabel={t('common.close')}>
      <AskProvider cancelLabel={t('common.cancel')} closeLabel={t('common.close')}>
        {children}
      </AskProvider>
    </ToastProvider>
  );
}

/** Everything a page can rely on, in the order it depends on each other. Tests hand in a fake API and no extension. */
export function AppProviders({ client, api = defaultApi, surface, locale, bridge, children }: {
  client: QueryClient;
  api?: ApiClient;
  surface: ChatSurface;
  locale?: Locale;
  bridge?: BridgeProviderProps['bridge'];
  children: ReactNode;
}) {
  return (
    <QueryClientProvider client={client}>
      <ApiProvider api={api}>
        <I18nProvider locale={locale}>
          <Dialogues>
            <BridgeProvider bridge={bridge}>
              <SurfaceProvider surface={surface}>
                <ChatProvider>{children}</ChatProvider>
              </SurfaceProvider>
            </BridgeProvider>
          </Dialogues>
        </I18nProvider>
      </ApiProvider>
    </QueryClientProvider>
  );
}
