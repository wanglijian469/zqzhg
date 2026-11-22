import {useId} from 'react';
import {useLanguage} from './ui';
import type {ReferencePriceInput} from './reference-price';

export function ReferencePriceFields({value, onChange, invalid}: {
  value: ReferencePriceInput;
  onChange: (value: ReferencePriceInput) => void;
  invalid?: boolean;
}) {
  const {t} = useLanguage();
  const help = useId();
  return <div className="reference-price-fields" data-field="reference_price" role="group" aria-label={t('referencePrice')}>
    <label>{t('referencePrice')}
      <select value={value.kind} onChange={event => onChange({...value, kind: event.target.value as ReferencePriceInput['kind']})}>
        <option value="negotiable">{t('priceNegotiable')}</option>
        <option value="fixed">{t('priceFixed')}</option>
        <option value="range">{t('priceRange')}</option>
      </select>
    </label>
    {value.kind !== 'negotiable' && <div className="reference-price-amounts">
      <label>{t(value.kind === 'fixed' ? 'priceAmountCNY' : 'priceMinCNY')}
        <input inputMode="decimal" value={value.min} maxLength={12} aria-invalid={invalid || undefined} aria-describedby={invalid ? help : undefined}
          onChange={event => onChange({...value, min: event.target.value})}/>
      </label>
      {value.kind === 'range' && <label>{t('priceMaxCNY')}
        <input inputMode="decimal" value={value.max} maxLength={12} aria-invalid={invalid || undefined} aria-describedby={invalid ? help : undefined}
          onChange={event => onChange({...value, max: event.target.value})}/>
      </label>}
    </div>}
    {invalid && <small className="field-error" id={help}>{t('invalid_reference_price')}</small>}
  </div>;
}
