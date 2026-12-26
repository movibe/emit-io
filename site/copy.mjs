const en = {
  lang: 'en',
  locale: 'en-US',
  path: '',
  title: 'emit-io: one TypeScript API for logs, events and errors',
  description:
    'Write one typed call and emit-io delivers it to the tools you already use, in Node, on the edge, in the browser and in React Native. Open source, no dependencies in the core.',
  skip: 'Skip to content',
  other: { label: 'Português', lang: 'pt-BR' },
  nav: { label: 'Main', docs: 'Docs' },
  and: 'and',
  display: {
    label: 'Appearance',
    light: 'Use light theme',
    dark: 'Use dark theme',
    pause: 'Pause animations',
    play: 'Play animations',
  },
  colors: {
    legend: 'Octopuses change color. Pick a species:',
    names: ['Glowing sucker', 'Blue-ringed', 'Dumbo', 'Glass'],
  },
  copy: { action: 'Copy', name: 'Copy the install command', done: 'Copied', failed: 'Copy failed' },

  heading: 'One API for logs, events and errors',
  intro:
    'Write one typed call and emit-io delivers it to the tools you already use. It runs in Node, on the edge, in the browser and in React Native.',
  source: 'View on GitHub',

  demo: {
    legend: 'Send a call and see where it goes',
    calls: [
      { id: 'log', name: 'Log', code: "emit.info('order created', { orderId: 'o_1' })" },
      { id: 'event', name: 'Product event', code: "emit.event('purchase', { total: 99 })" },
      {
        id: 'error',
        name: 'Error',
        code: "emit.captureError('checkout', 'payment', false, error)",
      },
      {
        id: 'audit',
        name: 'Audit record',
        code: "emit.audit({ action: 'invoice.refund', actor, target })",
      },
    ],
    consent: 'The person accepted analytics',
    goes: 'Goes to {list}.',
    notes: {
      log: 'Logs do not depend on consent.',
      event: 'Only the tools that track product events get it.',
      error: 'OpenPanel is left out because it does not track errors.',
      audit: 'It is never sampled out or rate limited.',
      denied: 'Goes nowhere. Without consent the event is dropped, not saved for later.',
    },
  },

  setup: {
    heading: 'Set it up in one file',
    body: [
      'Transports receive logs. Providers receive product events, users and errors. Change a tool here and the rest of your code stays as it is.',
      'emit-io has no server of its own: your data goes straight to the tools you choose.',
    ],
    tools: 'Ready connections, plus local files and the console',
  },
  frameworks: {
    heading: 'Then plug it into your framework',
    body: 'Each request gets an id, its duration and its result, and your error handler logs what went wrong. There are also packages for Elysia, Astro, React Router, TanStack Start and React.',
    tabs: 'Framework',
  },
  request: {
    heading: 'One entry tells the whole request',
    body: 'Add what you know as you learn it. When the request ends, emit-io writes one entry with all of it, so you search once instead of piecing lines together. Errors say why they happened and how to fix them. This is what an Express app writes.',
    tabs: 'Result of the payment',
    accepted: 'Card accepted',
    declined: 'Card declined',
  },
  secrets: {
    heading: 'Secrets stay out of your logs',
    body: 'Passwords, tokens, API keys, card numbers and emails are recognized by field name or by format and masked before a log entry leaves your app. It is on by default. No filter knows every secret, so add the names of your own fields. Product events are not masked: use <code>redact()</code> for those.',
    before: 'You write',
    after: 'Your logs get',
  },
  ai: {
    heading: 'Know what each AI answer cost',
    body: 'Every answer becomes one entry with its tokens, tools and time, and with its cost once you list the price of your model. The request gets the totals. This assistant, built with the AI SDK, replied with a 200, but the ticket it promised was never opened.',
    privacy:
      'Prompts and answers are not logged unless you ask for it. The message of an API or tool error is logged, and it can quote the prompt.',
    tabs: 'AI library',
    first: 'Model call',
    tool: 'openTicket',
    second: 'Model call',
    failed: 'Failed: 403 Ticket creation denied',
    timeline: 'Timeline of the answer',
    facts: { input: 'Input tokens', cached: 'From cache', output: 'Output tokens', cost: 'Cost' },
  },
  typed: {
    heading: 'Typos fail in the editor, not in the dashboard',
    body: 'Declare your events once and TypeScript checks every name and property. If your team keeps the events in a YAML file, emit-io-codegen writes the types and fails the build when code and file no longer match.',
  },
  audit: {
    heading: 'Notice when someone edits the record',
    body: 'Keep who did what, to what and why. With a secret, each record is sealed together with the one before it, so a change shows up in the check.',
    records: 'Audit records',
    by: 'by {actor} on {target}',
    change: 'Change the second record',
    restore: 'Restore the second record',
    limit:
      'Records removed from the end leave no trace in the rest. Keep a second copy to catch that.',
  },
  cli: {
    heading: 'Ask your logs from the terminal',
    body: 'Filter local log files by level and by the fields of their context, find setup problems and verify audit trails. Add <code>--json</code> to <code>logs</code> or <code>doctor</code> and your coding agent can read the same answers.',
  },
  start: {
    heading: 'Start with the core',
    body: 'emit-io-core has no dependencies and needs Node 22 or later on the server. Add the other packages when you need them.',
    guide: 'Read the quick start',
    migrate: 'Upgrade from version 3',
  },
  footer: 'Open source under the MIT license.',
}

const pt = {
  lang: 'pt-BR',
  locale: 'pt-BR',
  path: 'pt/',
  title: 'emit-io: uma API TypeScript para logs, eventos e erros',
  description:
    'Escreva uma chamada tipada e o emit-io entrega nas ferramentas que você já usa, no Node, na edge, no navegador e no React Native. Código aberto, sem dependências no core.',
  skip: 'Ir para o conteúdo',
  other: { label: 'English', lang: 'en' },
  nav: { label: 'Principal', docs: 'Docs' },
  and: 'e',
  display: {
    label: 'Aparência',
    light: 'Usar tema claro',
    dark: 'Usar tema escuro',
    pause: 'Pausar animações',
    play: 'Retomar animações',
  },
  colors: {
    legend: 'Polvos mudam de cor. Escolha uma espécie:',
    names: ['Ventosas de luz', 'Anéis azuis', 'Dumbo', 'Vidro'],
  },
  copy: {
    action: 'Copiar',
    name: 'Copiar o comando de instalação',
    done: 'Copiado',
    failed: 'Não foi possível copiar',
  },

  heading: 'Uma API para logs, eventos e erros',
  intro:
    'Escreva uma chamada tipada e o emit-io entrega nas ferramentas que você já usa. Funciona no Node, na edge, no navegador e no React Native.',
  source: 'Ver no GitHub',

  demo: {
    legend: 'Envie uma chamada e veja aonde ela chega',
    calls: [
      { id: 'log', name: 'Log', code: en.demo.calls[0].code },
      { id: 'event', name: 'Evento de produto', code: en.demo.calls[1].code },
      { id: 'error', name: 'Erro', code: en.demo.calls[2].code },
      { id: 'audit', name: 'Registro de auditoria', code: en.demo.calls[3].code },
    ],
    consent: 'A pessoa aceitou analytics',
    goes: 'Chega em {list}.',
    notes: {
      log: 'Logs não dependem de consentimento.',
      event: 'Só recebem as ferramentas que acompanham eventos de produto.',
      error: 'O OpenPanel fica de fora porque não acompanha erros.',
      audit: 'Nunca é descartado por amostragem nem por limite de volume.',
      denied: 'Não chega a lugar nenhum. Sem consentimento, o evento é descartado, não guardado.',
    },
  },

  setup: {
    heading: 'Configure em um arquivo só',
    body: [
      'Transports recebem logs. Providers recebem eventos de produto, usuários e erros. Troque uma ferramenta aqui e o resto do código continua igual.',
      'O emit-io não tem servidor próprio: seus dados vão direto para as ferramentas que você escolher.',
    ],
    tools: 'Conexões prontas, além de arquivos locais e do console',
  },
  frameworks: {
    heading: 'Depois conecte ao seu framework',
    body: 'Cada requisição ganha um id, a duração e o resultado, e o tratamento de erros registra o que falhou. Também há pacotes para Elysia, Astro, React Router, TanStack Start e React.',
    tabs: 'Framework',
  },
  request: {
    heading: 'Uma entrada conta a requisição inteira',
    body: 'Acrescente o que você sabe conforme descobre. Quando a requisição termina, o emit-io grava uma entrada com tudo, e você busca uma vez em vez de juntar linhas. Os erros dizem por que aconteceram e como resolver. É isto que um app Express grava.',
    tabs: 'Resultado do pagamento',
    accepted: 'Cartão aceito',
    declined: 'Cartão recusado',
  },
  secrets: {
    heading: 'Segredos ficam fora dos seus logs',
    body: 'Senhas, tokens, chaves de API, números de cartão e emails são reconhecidos pelo nome do campo ou pelo formato e mascarados antes de a entrada de log sair do seu app. Já vem ligado. Nenhum filtro conhece todos os segredos, então inclua os nomes dos seus campos. Eventos de produto não são mascarados: use <code>redact()</code> neles.',
    before: 'Você escreve',
    after: 'Seus logs recebem',
  },
  ai: {
    heading: 'Saiba quanto custou cada resposta da IA',
    body: 'Cada resposta vira uma entrada com tokens, ferramentas e tempo, e com o custo quando você informa o preço do modelo. A requisição recebe os totais. Este assistente, feito com o AI SDK, respondeu com 200, mas o chamado que ele prometeu nunca foi aberto.',
    privacy:
      'Prompts e respostas não são registrados, a menos que você peça. A mensagem de erro da API ou de uma ferramenta é registrada e pode citar o prompt.',
    tabs: 'Biblioteca de IA',
    first: 'Chamada ao modelo',
    tool: 'openTicket',
    second: 'Chamada ao modelo',
    failed: 'Falhou: 403 Ticket creation denied',
    timeline: 'Linha do tempo da resposta',
    facts: {
      input: 'Tokens de entrada',
      cached: 'Vindos do cache',
      output: 'Tokens de saída',
      cost: 'Custo',
    },
  },
  typed: {
    heading: 'O erro de digitação aparece no editor, não no painel',
    body: 'Declare seus eventos uma vez e o TypeScript confere cada nome e cada propriedade. Se a equipe mantém os eventos em um arquivo YAML, o emit-io-codegen escreve os tipos e quebra o build quando código e arquivo deixam de bater.',
  },
  audit: {
    heading: 'Perceba quando alguém altera o registro',
    body: 'Guarde quem fez o quê, em quê e por quê. Com um segredo, cada registro é selado junto com o anterior, e qualquer mudança aparece na verificação.',
    records: 'Registros de auditoria',
    by: 'por {actor} em {target}',
    change: 'Alterar o segundo registro',
    restore: 'Restaurar o segundo registro',
    limit:
      'Registros removidos do final não deixam marca nos demais. Guarde uma segunda cópia para perceber isso.',
  },
  cli: {
    heading: 'Pergunte aos seus logs pelo terminal',
    body: 'Filtre arquivos de log pelo nível e pelos campos do contexto, encontre problemas na configuração e verifique trilhas de auditoria. Com <code>--json</code> em <code>logs</code> ou <code>doctor</code>, seu agente de código lê as mesmas respostas.',
  },
  start: {
    heading: 'Comece pelo core',
    body: 'O emit-io-core não tem dependências e pede Node 22 ou mais novo no servidor. Adicione os outros pacotes quando precisar.',
    guide: 'Ler o início rápido',
    migrate: 'Atualizar da versão 3',
  },
  footer: 'Código aberto sob a licença MIT.',
}

export const pages = [en, pt]
