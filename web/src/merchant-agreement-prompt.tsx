import {useEffect, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {createPortal} from 'react-dom';
import {api, APIError, body, token} from './api';
import {pendingMerchantAgreements, registerMerchantAgreementPrompt, type MerchantAgreement} from './merchant-agreement-gate';
import {ErrorState, Modal, useLanguage} from './ui';

type Request = {documents: MerchantAgreement[]; session: string; resolve: () => void; reject: (reason: APIError) => void};

export function MerchantAgreementPrompt() {
  const {lang, t} = useLanguage();
  const zh = lang === 'zh';
  const [request, show] = useState<Request>();
  const [error, setError] = useState('');
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const active = useRef<Request | null>(null);

  useEffect(() => {
    const unregister = registerMerchantAgreementPrompt((documents, session) => new Promise((resolve, reject) => {
      active.current?.reject(new APIError('sessionExpired'));
      const next = {documents, session, resolve, reject};
      active.current = next;
      setError('');
      show(next);
    }));
    return () => {
      unregister();
      active.current?.reject(new APIError('agreement_cancelled'));
      active.current = null;
    };
  }, []);

  function finish(current: Request, error?: APIError) {
    if (active.current !== current) return;
    active.current = null;
    show(undefined);
    if (error) current.reject(error);
    else current.resolve();
  }

  async function accept(current: Request) {
    if (busy.current) return;
    if (token('merchant') !== current.session) {
      finish(current, new APIError('sessionExpired'));
      return;
    }
    busy.current = true;
    setSaving(true);
    setError('');
    try {
      const agreements = current.documents.map(({key, version, digest}) => ({key, version, digest}));
      await api('/merchant/service-acceptances', {method: 'POST', body: body({agreements, source: 'web'})}, 'merchant');
      finish(current);
    } catch (failure) {
      const code = (failure as APIError).code || 'network_error';
      if (code === 'agreement_required') {
        try {
          const documents = await pendingMerchantAgreements(current.session);
          if (active.current !== current) return;
          if (!documents.length) {
            finish(current);
            return;
          }
          const refreshed = {...current, documents};
          active.current = refreshed;
          show(refreshed);
        } catch (reloadFailure) {
          if (active.current === current) setError((reloadFailure as APIError).code || 'network_error');
          return;
        }
      }
      setError(code);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  if (!request) return null;
  return createPortal(<Modal labelledBy="merchant-agreement-title" closeDisabled={saving}
    close={() => {if (!busy.current) finish(request, new APIError('agreement_cancelled'));}}>
    <h2 id="merchant-agreement-title">{zh ? '确认当前服务协议' : 'Review the current service agreements'}</h2>
    <p>{zh ? '请阅读下列协议中有关资料公开、内容权利、平台审核和个人信息处理的条款。确认后将继续本次操作。'
      : 'Review the terms on publication, content rights, platform review, and personal information before continuing.'}</p>
    <ul>{request.documents.map(doc => <li key={doc.id}>
      <Link to={`/services/${doc.key}?version=${doc.version}`} target="_blank" rel="noopener">
        {zh ? doc.title : doc.title_en || doc.title} · v{doc.version}
      </Link>
    </li>)}</ul>
    {error && <ErrorState code={error}/>}
    <div className="form-actions">
      <button type="button" className="button secondary" disabled={saving}
        onClick={() => finish(request, new APIError('agreement_cancelled'))}>{t('cancel')}</button>
      <button type="button" className="button" disabled={saving} onClick={() => void accept(request)}>
        {saving ? t('loading') : zh ? '同意并继续' : 'Agree and continue'}
      </button>
    </div>
  </Modal>, document.body);
}
