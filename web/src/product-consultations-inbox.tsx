import {useRef, useState, type FormEvent} from 'react';
import {Link, useSearchParams} from 'react-router-dom';
import {api, APIError, body} from './api';
import {contactLabels, type ConsultationContactMethod} from './product-consultation-form';
import {ErrorState, Loading, Pager, useLanguage, useLoad} from './ui';

type ConsultationStatus = 'pending' | 'handled';
interface Consultation {
  id: number;
  product_id: number;
  vendor_id: number;
  product_name: string;
  vendor_name: string;
  message: string;
  contact_method: ConsultationContactMethod;
  contact: string;
  status: ConsultationStatus;
  created_at: string;
}
interface ConsultationPage {items: Consultation[]; total: number; page: number; page_size: number}

export function ProductConsultationsInbox({role}: {role: 'merchant' | 'admin'}) {
  const {t, lang} = useLanguage();
  const [params, setParams] = useSearchParams();
  const [busy, setBusy] = useState<number>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const updating = useRef(false);
  const platform = role === 'admin';
  const endpoint = '/' + role + '/product-consultations';
  const filters = platform ? ['product', 'vendor', 'status'] : ['product', 'status'];
  const query = new URLSearchParams();
  for (const key of [...filters, 'page']) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  const result = useLoad<ConsultationPage>(endpoint + '?' + query, role);

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    for (const key of filters) {
      const value = String(form.get(key) || '').trim();
      if (value) next.set(key, value);
    }
    setNotice('');
    setError('');
    setParams(next);
  }

  async function changeStatus(item: Consultation) {
    if (updating.current) return;
    updating.current = true;
    setBusy(item.id);
    setNotice('');
    setError('');
    try {
      await api(endpoint + '/' + item.id + '/status', {
        method: 'PUT', body: body({status: item.status === 'pending' ? 'handled' : 'pending'}),
      }, role);
      setNotice('consultationStatusSaved');
      if (result.data?.page && result.data.page > 1 && result.data.items.length === 1 && params.get('status')) {
        setParams(old => {
          const next = new URLSearchParams(old);
          next.set('page', String(result.data!.page - 1));
          return next;
        });
      } else result.reload();
    } catch (failure) {
      setError(failure instanceof APIError ? failure.code : 'network_error');
    } finally {
      updating.current = false;
      setBusy(undefined);
    }
  }

  return <section className={'consultation-inbox ' + (platform ? 'admin-panel' : 'workspace-panel')}>
    {!platform && <h1>{t('productConsultations')}</h1>}
    <form className="consultation-filters" key={JSON.stringify(filters.map(key => params.get(key)))} onSubmit={filter}>
      {platform && <label>{t('consultationVendorFilter')}
        <input name="vendor" defaultValue={params.get('vendor') || ''} maxLength={200}/>
      </label>}
      <label>{t('consultationProductFilter')}
        <input name="product" defaultValue={params.get('product') || ''} maxLength={200}/>
      </label>
      <label>{t('status')}
        <select name="status" defaultValue={params.get('status') || ''}>
          <option value="">{t('allStatus')}</option>
          <option value="pending">{t('consultationPending')}</option>
          <option value="handled">{t('consultationHandled')}</option>
        </select>
      </label>
      <button className="button secondary">{t('search')}</button>
    </form>
    {notice && <p className="notice success" role="status">{t(notice)}</p>}
    {error && <ErrorState code={error}/>}
    {result.error ? <ErrorState code={result.error} retry={result.reload}/> : !result.data ? <Loading/> : <>
      <div className="consultation-records">
        {result.data.items.map(item => <article className="consultation-record" key={item.id}>
          <header>
            <div>
              <h2><Link to={'/products/' + item.product_id} target="_blank" rel="noopener">{item.product_name}</Link></h2>
              <span className="muted">{item.vendor_name} · #{item.product_id}</span>
            </div>
            <span className={'badge ' + (item.status === 'pending' ? 'pending' : 'approved')}>
              {t(item.status === 'pending' ? 'consultationPending' : 'consultationHandled')}
            </span>
          </header>
          <p className="consultation-record-message">{item.message}</p>
          <dl><dt>{t(contactLabels[item.contact_method])}</dt><dd>{item.contact}</dd></dl>
          <div className="consultation-record-actions">
            <time className="muted" dateTime={item.created_at}>{new Date(item.created_at).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US')}</time>
            {!platform && <button className="button secondary" disabled={busy !== undefined} onClick={() => void changeStatus(item)}>
              {t(busy === item.id ? 'loading' : item.status === 'pending' ? 'consultationMarkHandled' : 'consultationReopen')}
            </button>}
          </div>
        </article>)}
        {!result.data.items.length && <p className="muted">{t('consultationsEmpty')}</p>}
      </div>
      <Pager page={result.data.page} total={result.data.total} size={result.data.page_size} onPage={page => {
        query.set('page', String(page));
        setParams(query);
      }}/>
    </>}
  </section>;
}
