// Settings › Agents: the agents yoji chats with. Capy connects with an API key that the backend checks and stores
// encrypted; the canvas agent, an MCP agent, signs in here with the same card Integrations uses for its providers.
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import type { ClearAfter } from '../../../shared/agents';
import type { AgentConnection } from '../../../shared/agentAdapter';
import { ProviderMark } from '../ProviderMark';
import { integrationError, openExternal, setClearChats, useAgentConnections, useIntegrations, useIntegrationsSource, useModelDefaults, type IntegrationsSource } from '../integrationsData';
import { ModelPicker } from '../ModelPicker';
import { toast, useUI } from '../store';
import { ConfirmDisconnect, PROVIDERS, ProviderCard } from './SettingsIntegrations';
import './SettingsIntegrations.css';
import { CANVAS, CANVAS_NAME } from '../../../shared/canvasAgent';
import { CAPY_API_SETTINGS } from '../../../shared/capyLinks';
import type { Key } from '../../../shared/i18n';
import { useT } from '../../../shared/i18n/react';

const CLEAR: Record<ClearAfter, Key> = { '1d': 'settings.agents.clear.1d', '3d': 'settings.agents.clear.3d', '1w': 'settings.agents.clear.1w', never: 'settings.agents.clear.never' };

export function SettingsAgents(): ReactElement {
  const connections = useAgentConnections();
  const source = useIntegrationsSource();
  const capy = connections?.find((c) => c.kind === 'capy');
  const integrations = useIntegrations();
  const canvasConnected = integrations.connections.some((c) => c.provider === CANVAS);
  const canvasShown = canvasConnected || integrations.providers.some((x) => x.provider === CANVAS && x.configured);
  const t = useT();
  return (
    <>
      <header className="st-ph">
        <div>
          <h1>{t('settings.nav.agents')}</h1>
          <p>{t('settings.agents.desc')}</p>
        </div>
      </header>
      <section className="st-card si-card" aria-label="Capy">
        <div className="si-head">
          <span className="si-logo">
            <ProviderMark provider="capy" size={20} />
          </span>
          <div className="st-rt">
            <b>Capy</b>
            <span>{t('settings.agents.capyPurpose')}</span>
          </div>
          <div className="st-rc">{connections && capy && source ? <CapyDisconnect source={source} /> : null}</div>
        </div>
        {connections ? <CapyKey capy={capy} source={source} /> : null}
        {capy ? <CapyDefaults /> : null}
      </section>
      {canvasShown ? (
        <ProviderCard p={PROVIDERS.find((p) => p.id === CANVAS)!} list={integrations}>
          {canvasConnected ? <ClearChats /> : null}
        </ProviderCard>
      ) : null}
    </>
  );
}

/** A row like General's: a title and a line on the left, the control on the right. */
function Row({ title, desc, children }: { title: string; desc: string; children: ReactNode }): ReactElement {
  return (
    <div className="st-row">
      <div className="st-rt">
        <b>{title}</b>
        <span>{desc}</span>
      </div>
      <div className="st-rc">{children}</div>
    </div>
  );
}

/** Capy's defaults for new chats, once Capy is connected: the workspace's model and the Capy project. */
function CapyDefaults(): ReactElement {
  const source = useIntegrationsSource(), defaults = useModelDefaults();
  const [projects, setProjects] = useState<{ id: string; name: string }[] | null>(null);
  const t = useT();
  useEffect(() => {
    if (!source?.capyProjects) return;
    let live = true;
    source.capyProjects().then((p) => live && setProjects(p), (e: unknown) => live && (setProjects([]), toast(integrationError(e), false, 'error')));
    return () => void (live = false);
  }, [source]);
  const run = (p: Promise<unknown> | undefined) => void p?.catch((e: unknown) => toast(integrationError(e), false, 'error'));
  const projectId = defaults?.projectId ?? '';
  return (
    <>
      <Row title={t('settings.agents.defaultModel')} desc={t('settings.agents.defaultModelDesc')}>
        <ModelPicker caption={t('settings.agents.workspaceDefault')} value={defaults?.workspace ?? null} disabled={!source || !defaults} onChange={(model) => run(source?.setModelDefault?.('workspace', model))} />
      </Row>
      <Row title={t('settings.agents.project')} desc={t('settings.agents.projectDesc')}>
        <select className="dsel" aria-label={t('settings.agents.capyProject')} value={projectId} disabled={!source || !defaults || !projects} onChange={(e) => run(source?.setCapyProject?.(e.target.value || null))}>
          <option value="">{t(projects ? 'settings.agents.capyDefault' : 'settings.loading')}</option>
          {projectId && projects && !projects.some((p) => p.id === projectId) ? <option value={projectId}>{projectId}</option> : null}
          {(projects ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Row>
    </>
  );
}

/** How long a finished agent chat you've read stays in Chats; only the agent's chats are cleared, so it lives on the agent's card. */
function ClearChats(): ReactElement {
  const { clearChats } = useUI();
  const t = useT();
  return (
    <div className="si-acct">
      <Row title={t('settings.agents.clearAfter')} desc={t('settings.agents.clearDesc', { agent: CANVAS_NAME })}>
        <div className="seg" role="radiogroup" aria-label={t('settings.agents.clearAfter')}>
          {(Object.keys(CLEAR) as ClearAfter[]).map((id) => (
            <button key={id} type="button" role="radio" aria-checked={clearChats === id} className={clearChats === id ? 'on' : ''} onClick={() => setClearChats(id)}>
              {t(CLEAR[id])}
            </button>
          ))}
        </div>
      </Row>
    </div>
  );
}

function CapyDisconnect({ source }: { source: IntegrationsSource }): ReactElement {
  const [asking, setAsking] = useState(false);
  const t = useT();
  return (
    <>
      <button className="btn" onClick={() => setAsking(true)}>
        {t('settings.disconnect')}
      </button>
      {asking ? (
        <ConfirmDisconnect
          name="Capy"
          text={t('settings.agents.capyDisconnectText')}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            void report(source.disconnectCapy(), t('settings.disconnectedName', { name: 'Capy' }));
          }}
        />
      ) : null}
    </>
  );
}

/** The key field: to connect Capy, or to replace a key you saved. */
function CapyKey({ capy, source }: { capy: AgentConnection | undefined; source: IntegrationsSource | null }): ReactElement {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const t = useT();
  const save = () => {
    if (!source || !key.trim() || busy) return;
    setBusy(true);
    source.connectCapy(key).then(
      () => {
        setKey('');
        toast(capy ? t('settings.agents.savedKey') : t('settings.connectedName', { name: 'Capy' }), false, 'success');
      },
      (e: unknown) => toast(integrationError(e), false, 'error'),
    ).finally(() => setBusy(false));
  };
  return (
    <>
      {capy ? null : (
        <div className="si-note">
          <CapyKeyHelp />
          {t('settings.agents.capyNote')}
        </div>
      )}
      <div className="st-row si-key" onKeyDown={(e) => e.key === 'Enter' && save()}>
        <span className="st-rt">
          <b>{t(capy ? 'settings.replaceKey' : 'settings.apiKey')}</b>
        </span>
        <span className="st-rc">
          <input className="st-in" type="password" value={key} spellCheck={false} autoComplete="off" aria-label={t('settings.agents.capyKey')} placeholder={t('settings.agents.capyKeyPlaceholder')} onChange={(e) => setKey(e.target.value)} />
          <button className="btn pri" disabled={!source || !key.trim() || busy} onClick={save}>
            {t(busy ? 'settings.checking' : capy ? 'settings.save' : 'settings.connect')}
          </button>
        </span>
      </div>
    </>
  );
}

/** Where a Capy key comes from. Capy shows a key only once, so someone without it makes a new one under Settings → API. */
export function CapyKeyHelp(): ReactElement {
  const t = useT();
  return (
    <div className="capy-help">
      <span>{t('settings.agents.capyKeyOnce')}</span>
      <button type="button" className="btn" onClick={() => openExternal(CAPY_API_SETTINGS)}>
        {t('settings.agents.capyOpenApi')}
      </button>
    </div>
  );
}

/** Runs a settings action, then says how it went. */
const report = (p: Promise<unknown>, done: string) =>
  p.then(
    () => toast(done, false, 'success'),
    (e: unknown) => toast(integrationError(e), false, 'error'),
  );
