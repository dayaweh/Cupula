/** O Zod testa `new Function('')` por padrão e a CSP proíbe `eval`; `jitless` desliga o teste. Precisa rodar antes da primeira validação. */
import { z } from 'zod';

z.config({ jitless: true });
