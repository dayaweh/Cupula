import { instanteFixo } from './relogio-fixo.ts';

if (process.env.CUPULA_E2E_RELOGIO_FIXO_DO_SERVIDOR === '1') {
  const relogioReal = Date.now.bind(Date);
  const inicioReal = relogioReal();
  const inicioFixo = instanteFixo();
  Date.now = () => inicioFixo + (relogioReal() - inicioReal);
}
