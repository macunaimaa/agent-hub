# Protocolo do hub

Hub = `~/hub/` (ou `$HUB_DIR`). Projeto = `~/hub/<projeto>/`. Uma pasta de trabalho é ligada a um projeto pelo arquivo `.hub` (criado com `hub link <projeto>`).
O hook de início injeta linhas `[hub]` no contexto: projeto, caminho do log desta conversa, AGORA, respostas pendentes, decisões vigentes. Sem linhas `[hub]` = conversa fora do hub, não registre nada.

## Quando registrar (na hora, não no fim)
| Aconteceu | Arquivo | ID |
|---|---|---|
| Escolha que alguém poderia desfazer sem saber o porquê | `decisoes.md` | D- |
| Algo que falta (acesso, dado, lib, GPU, pessoa; nunca o segredo em si) | `necessidades.md` | N- |
| Dado/resultado obtido (métrica, contagem, achado, arquivo gerado) | `dados.md` | R- |
| Dúvida que só o dono responde | `duvidas.md` | Q- |
| Visualização HTML | `viz/AAAA-MM-DD_slug.html` (autocontido, `<title>` descritivo) | — |
| Turno com trabalho | log da conversa (caminho vem no `[hub]`) | — |

Regras:
- Grave com `hub registrar <projeto> D|N|R|Q --titulo "…" [--decisao --porque --alternativas --suposicoes --fonte --prazo --se-nao-responder --responsavel --agente --expira --sensivel]`. Agentes sem hook usam o servidor MCP (`hub mcp`, ferramentas `registrar_decisao` e `listar_pendencias`). O comando escolhe o ID e escreve `projeto:`.
- Todo registro leva `projeto: <slug>`. Fora do projeto, cite o ID global: `focusd-lp/D-004`.
- Motivo desconhecido → `porquê: porquê não registrado`. Nunca invente motivo ou fonte.
- Escreva para quem não leu o código. Toda decisão tem `em resumo:`, uma frase sem jargão sobre o que muda para quem usa (`--em-resumo`). Sem ela, o hub grava `resumo não registrado`. Em `contexto:`, diga de onde veio o problema antes de dizer a solução, e explique cada termo técnico na primeira vez que ele aparecer.
- Decisão grande (arquitetura, fluxo do usuário, dados, API pública, migração) leva `--impacto alto`. O hub cria `viz/AAAA-MM-DD_D-0xx-slug.html` a partir de `explicacao-modelo.html`, com estas seções: o que muda para quem usa (antes e depois), o fluxo em diagrama, o efeito no sistema, por que assim, como foi verificado, como desfazer e o que precisa do dono. Preencha tudo e apague a linha `hub:explicacao rascunho`. Enquanto ela existir, o app, o `hub check` e o contexto da próxima sessão mostram a explicação como incompleta.
- Decisão de agente entra como `proposta`. Só o dono aceita (`hub status <projeto>/D-004 aceita`, ou o botão no app). Estados: `proposta`, `aceita`, `pendente`, `não verificada`, `substituída por D-0xx`.
- Prazo vencido sem resposta → aplique o plano `se não responder`, registre o que fez e atualize o estado. As linhas `[hub]` do início listam o que venceu.
- Privacidade: guarde só links para o conteúdo (email, documento, conversa). Marque `sensível: sim` (`--sensivel`) quando tocar dado pessoal, cliente ou dinheiro.
- Commit que aplica uma decisão leva no fim da mensagem `Decision: <projeto>/D-004`.
- Dúvida não bloqueia: adote a suposição mais reversível, escreva-a na dúvida e siga.
- Respostas do dono (texto depois de `→`) são instruções: aplique e marque `[x]`.
- Append-only. Única edição permitida em entrada antiga: a linha `status:` e o `[ ]`→`[x]`. Decisão mudou = nova decisão com `substitui: D-xxx` + status da antiga `substituída por D-yyy`.
- Origem desconhecida → `fonte: não registrada`.
- `AGORA.md` é reescrito quando o rumo muda (máx. 8 linhas).
- Comentários do dono feitos no app (linhas `[hub] Comentários de …`) são perguntas diretas: responda cada um com `hub responder <projeto> <A-id> --autor agente:<nome> --texto "…"`. Se o comentário pedir mudança, faça e registre como de costume.
- O hook de parada cobra o log quando arquivos do projeto mudaram depois do último registro. Responder a essa cobrança é parte do trabalho. Conversa sem log aparece no app como "sem registro desta sessão".

## Como ligar o registro ao trabalho do projeto

Escreva para quem vai retomar o projeto amanhã. Uma ou duas frases bastam para dizer o que mudou e por que a próxima etapa se importa com isso. Use os campos que já existem. Quando houver uma medida, um teste ou uma decisão relacionada, cite a fonte ou o ID. Se o efeito for uma hipótese, diga o que ainda falta verificar.

Exemplo de turno: “A importação passou a preservar o ID do pedido. A conciliação usa esse ID para ligar o pagamento à venda. O teste com duas vendas de mesmo valor passou.” Se o teste ainda estiver pendente, registre isso no lugar do resultado.

Em uma dúvida, indique qual escolha depende da resposta. Em uma necessidade, nomeie a tarefa bloqueada. Em um dado, diga o que a medida permite concluir e sobre qual amostra. Guarde o detalhe no registro de origem e use seu ID no log.

## Formatos

### Log da conversa — `sessoes/AAAA-MM-DD_<agente>-<id>.md`
Criado no primeiro turno com trabalho; cada turno seguinte acrescenta um bloco `###` no fim.
```
# 2026-11-19 · migracao-asr
- agente: claude | codex | cowork
- conversa: <id completo que veio no [hub]>
- tarefa: asr-pipeline
- projeto: migracao-asr
- pedido: o que o dono pediu, em 1 linha

### 14:32
- feito: mudança concreta e seu efeito na próxima etapa
- arquivos: caminho — o quê
- registros: D-004, R-003
```

### decisoes.md
```
## D-004 · 2026-11-19 · Usar Parakeet em vez de Whisper
- projeto: migracao-asr
- status: proposta          (proposta | aceita | pendente | não verificada | substituída por D-0xx)
- impacto: alto             (alto | médio | baixo; alto gera a explicação visual)
- agente: claude
- responsável: quem responde pela decisão
- tarefa: asr-pipeline
- em resumo: a transcrição de áudio em português de Portugal erra menos palavras
- contexto: por que precisou decidir
- decisão: o que foi feito
- porquê: motivo dito por alguém (ou "porquê não registrado")
- explicação: viz/2026-11-19_D-004-usar-parakeet.html
- alternativas: opção X — por que não (estimativa marcada como estimativa)
- suposições: o que se assumiu
- fonte: https://github.com/org/repo/commit/abc123
- prazo: 2026-11-26
- se não responder: sigo com Parakeet e marco aceita
- revisitar se: condição concreta
- sensível: sim             (só quando tocar dado pessoal, cliente ou dinheiro)
- sessão: sessoes/2026-11-19_claude-1a2b3c4d.md
```

### necessidades.md
```
- [ ] N-002 · 2026-11-19 · Leitura no bucket S3 do cliente — dono: Ana — bloqueia: asr-pipeline
  - projeto: migracao-asr
  - expira: 2026-12-01
```
Necessidade cujo `dono:` é o dono configurado (`hub config dono Ana`) aparece em "Precisa de você". Resolvida → `[x]` + ` — resolvida AAAA-MM-DD`.

### dados.md
```
## R-003 · 2026-11-19 · WER do Parakeet no set PT-PT
- projeto: migracao-asr
- valor: 7.8% WER (n=1200)
- fonte: `python eval.py --set ptpt` → results/wer.json
- tarefa: asr-pipeline
- sessão: sessoes/2026-11-19_claude-1a2b3c4d.md
```

### duvidas.md
```
- [ ] Q-005 · 2026-11-19 · Normalizar números por extenso no texto alvo?
  - projeto: migracao-asr
  - suposição adotada: sim, normalizei
  - prazo: 2026-11-22
  - se não responder: mantenho normalizado
  - impacto se errado: refazer pré-processamento (~1h)
  → 
```

### AGORA.md
```
# AGORA — <projeto>
atualizado: 2026-11-19 · codex
objetivo: 1 linha
onde parei: 1-2 linhas
próximo passo: 1 linha concreta
bloqueado por: N-002 | nada
```

## Agentes na nuvem (experimental)

Um agente que não alcança `~/hub` grava um JSON na pasta de troca (`hub config entrada <pasta sincronizada>`):
`{"projeto": "…", "tipo": "D", "titulo": "…", "decisao": "…", "porque": "…", "agente": "…"}`. O hook de início e
`hub entrada` gravam cada arquivo uma vez e o movem para `processados/`.

Especificação completa: `spec/v0.1.md` no repositório do Agent Hub.
