// Settings › Chats, kept plain: the default chat model (what new chats and yoji Agent use, kept on the deployment so
// every device starts there), the providers you added, and a way to add one. Task drafts and Captain summaries run on
// the default model too.
import type { ReactElement } from 'react';
import { agentModelSet } from '../../../shared/agentClient';
import { useAgentModels } from '../AgentModelPicker';
import { ChatPicker, defaultPick } from '../AgentsBeta';
import { errorText } from '../data';
import { toast } from '../store';
import { AddProvider, ProviderList } from './SettingsModels';
import { useT } from '../../../shared/i18n/react';
import './SettingsAgent.css';

const fail = (e: unknown) => toast(errorText(e), false, 'error');

export function SettingsChats(): ReactElement {
  const m = useAgentModels(), conn = m.conn;
  const t = useT();
  return (
    <>
      <header className="st-ph">
        <div>
          <h1>{t('settings.nav.chats')}</h1>
          <p>{t('settings.chats.desc')}</p>
        </div>
      </header>
      <div className="st-card">
        <div className="st-row">
          <div className="st-rt">
            <b>{t('chats.defaultModel')}</b>
            <span>{m.note ?? t(m.built ? 'settings.chats.defaultUse' : 'settings.chats.addBelow')}</span>
          </div>
          <div className="st-rc">
            <ChatPicker caption={t('chats.defaultModel')} model={defaultPick(m.state)} onModel={(ref) => conn && void agentModelSet(conn, ref).catch(fail)} />
          </div>
        </div>
      </div>
      <ProviderList />
      <AddProvider />
    </>
  );
}
