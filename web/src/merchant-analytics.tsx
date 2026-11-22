import {useRef, useState, type CSSProperties} from 'react';
import {token} from './api';
import {type Collection} from './types';
import {ErrorState, Loading, Pager, useLanguage, useLoad} from './ui';
import './merchant-analytics.css';

type Counts = {
  showroom_views: number;
  showroom_visitors: number;
  product_views: number;
  product_visitors: number;
};
type VisitDay = Counts & {day: string};
type ProductVisits = {id: number; name: string; name_en: string; views: number; visitors: number};
type Report = {
  summary: Counts;
  daily: VisitDay[];
  products: Collection<ProductVisits>;
  from: string;
  to: string;
};

export function MerchantAnalytics() {
  const {lang, t} = useLanguage();
  const word = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const [days, setDays] = useState(7);
  const [page, setPage] = useState(1);
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const params = new URLSearchParams({days: String(days), page: String(page), q: query});
  const report = useLoad<Report>('/merchant/analytics?' + params, 'merchant');
  const session = token('merchant');
  const lastReport = useRef<{days: number; session: string; data: Report} | null>(null);
  if (report.data) lastReport.current = {days, session, data: report.data};
  const cached = lastReport.current;
  const overview = cached?.days === days && cached.session === session ? cached.data : undefined;
  const metrics: [keyof Counts, string][] = [
    ['showroom_views', word('展厅访问次数', 'Showroom views')],
    ['showroom_visitors', word('展厅去重访客', 'Unique showroom visitors')],
    ['product_views', word('产品访问次数', 'Product views')],
    ['product_visitors', word('产品去重访客', 'Unique product visitors')],
  ];
  const data = report.data;

  return <section className="workspace-panel merchant-analytics">
    <h1>{word('访问统计', 'Visit statistics')}</h1>
    <div className="merchant-analytics-period">
      <div role="group" aria-label={word('统计时段', 'Reporting period')}>
        {[7, 30, 90].map(count => <button type="button" key={count} aria-pressed={days === count}
          className={'button ' + (days === count ? '' : 'secondary')} onClick={() => {setDays(count);setPage(1);}}>
          {word(`最近 ${count} 天`, `Last ${count} days`)}
        </button>)}
      </div>
      {overview && <span className="muted">{overview.from} – {overview.to} {word('（北京时间）', '(Beijing time)')}</span>}
    </div>
    {overview && <>
      <dl className="merchant-analytics-summary">
        {metrics.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{overview.summary[key].toLocaleString(lang === 'zh' ? 'zh-CN' : 'en')}</dd></div>)}
      </dl>
      <VisitTrend rows={overview.daily} key={days}/>
    </>}
    <h2>{word('产品访问明细', 'Product visits')}</h2>
    <form className="merchant-analytics-search" onSubmit={event => {event.preventDefault();setQuery(input.trim());setPage(1);}}>
      <label>{word('产品名称', 'Product name')}<input value={input} onChange={event => setInput(event.target.value)} maxLength={200}/></label>
      <button className="button secondary">{t('search')}</button>
    </form>
    {report.error ? <ErrorState code={report.error} retry={report.reload}/> : !data && <Loading/>}
    {data && (data.products.items.length ? <>
      <table className="merchant-analytics-table">
        <thead><tr><th scope="col">{word('产品名称', 'Product name')}</th><th scope="col">{word('访问次数', 'Views')}</th>
          <th scope="col">{word('去重访客', 'Unique visitors')}</th></tr></thead>
        <tbody>{data.products.items.map(item => <tr key={item.id}>
          <th scope="row">{lang === 'en' && item.name_en ? item.name_en : item.name}</th><td>{item.views}</td><td>{item.visitors}</td>
        </tr>)}</tbody>
      </table>
      <Pager page={data.products.page} size={data.products.page_size} total={data.products.total} onPage={setPage}/>
    </> : <p className="muted">{word(query ? '没有匹配的产品' : '暂无产品', query ? 'No matching products' : 'No products yet')}</p>)}
  </section>;
}

function VisitTrend({rows}: {rows: VisitDay[]}) {
  const {lang} = useLanguage();
  const zh = lang === 'zh';
  const [metric, setMetric] = useState<'views' | 'visitors'>('views');
  const [selected, setSelected] = useState(rows.at(-1)?.day);
  const data = rows.map(row => ({day: row.day, showroom: row[`showroom_${metric}`], products: row[`product_${metric}`]}));
  const max = Math.max(1, ...data.map(row => Math.max(row.showroom, row.products)));
  const current = data.find(row => row.day === selected);
  const showroom = zh ? '展厅' : 'Showroom';
  const products = zh ? '产品' : 'Products';
  return <section className="merchant-analytics-trend">
    <h2>{zh ? '每日趋势' : 'Daily trends'}</h2>
    <div className="merchant-analytics-period" role="group" aria-label={zh ? '趋势指标' : 'Trend metric'}>
      <button type="button" className="button secondary" aria-pressed={metric === 'views'} onClick={() => setMetric('views')}>{zh?'访问次数':'Views'}</button>
      <button type="button" className="button secondary" aria-pressed={metric === 'visitors'} onClick={() => setMetric('visitors')}>{zh?'去重访客':'Unique visitors'}</button>
    </div>
    <p className="merchant-analytics-legend"><span>{showroom}</span><span>{products}</span></p>
    {current && <p role="status">{current.day} · {showroom} {current.showroom} · {products} {current.products}</p>}
    <div className="merchant-analytics-chart">
      <div className="merchant-analytics-bars" style={{'--days': data.length} as CSSProperties}>
        {data.map(row => <button type="button" key={row.day} onClick={() => setSelected(row.day)} aria-pressed={row.day === selected}
          aria-label={`${row.day} · ${showroom} ${row.showroom} · ${products} ${row.products}`}>
          <span style={{height: (row.showroom / max) * 100 + '%'}}/><span style={{height: (row.products / max) * 100 + '%'}}/>
        </button>)}
      </div>
    </div>
  </section>;
}
