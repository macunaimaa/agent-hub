# Protocolo do hub

Hub = `~/hub/` (ou `$HUB_DIR`). Projeto = `~/hub/<projeto>/`. Uma pasta de trabalho é ligada a um projeto pelo arquivo `.hub` (criado com `hub link <projeto>`).
O hook de início injeta linhas `[hub]` no contexto: projeto, caminho do log desta conversa, AGORA, respostas pendentes, decisões vigentes. Sem linhas `[hub]` = conversa fora do hub, não registre nada.

## Quando registrar (na hora, não no fim)
| Aconteceu | Arquivo | ID |
|---|---|---|
| Escolha que alguém poderia desfazer sem saber o porquê | `decisoes.md` | D- |
| Algo que falta (acesso, dado, lib, GPU, pessoa; nunca o segredo em si) | `necessidades.md` | N- |
| Dado/resultado obtido (métrica, contagem, achado, arquivo gerado) | `dados.md` | R- |
| Dúvida que só o Formiga responde | `duvidas.md` | Q- |
| Visualização HTML | `viz/AAAA-MM-DD_slug.html` (autocontido, `<title>` descritivo) | — |
| Turno com trabalho | log da conversa (caminho vem no `[hub]`) | — |

Regras:
- Próximo ID: `hub id <projeto> D|N|R|Q`.
- Dúvida não bloqueia: adote a suposição mais reversível, escreva-a na dúvida e siga.
- Respostas do Formiga (texto depois de `→`) são instruções: aplique e marque `[x]`.
- Append-only. Única edição permitida em entrada antiga: a linha `status:` e o `[ ]`→`[x]`. Decisão mudou = nova decisão com `substitui: D-xxx` + status da antiga `substituída por D-yyy`.
- Origem desconhecida → `fonte: não registrada`. Nunca invente motivo ou fonte.
- `AGORA.md` é reescrito quando o rumo muda (máx. 8 linhas).
- Comentários do Formiga feitos no app (linhas `[hub] Comentários do Formiga…`) são perguntas diretas: responda cada um com `hub responder <projeto> <A-id> --autor agente:<nome> --texto "…"`. Se o comentário pedir mudança, faça e registre como de costume.
- O hook de parada cobra o log quando arquivos do projeto mudaram depois do último registro. Responder a essa cobrança é parte do trabalho.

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
- pedido: o que o Formiga pediu, em 1 linha

### 14:32
- feito: mudança concreta e seu efeito na próxima etapa
- arquivos: caminho — o quê
- registros: D-004, R-003
```

### decisoes.md
```
## D-004 · 2026-11-19 · Usar Parakeet em vez de Whisper
- status: aceita            (proposta | aceita | substituída por D-0xx)
- tarefa: asr-pipeline
- contexto: por que precisou decidir
- decisão: o que foi feito
- alternativas: opção X — por que não (estimativa marcada como estimativa)
- revisitar se: condição concreta
- sessão: sessoes/2026-11-19_claude-1a2b3c4d.md
```

### necessidades.md
```
- [ ] N-002 · 2026-11-19 · Leitura no bucket S3 do cliente — dono: Formiga — bloqueia: asr-pipeline
```
`dono: Formiga` aparece em "Precisa de você". Resolvida → `[x]` + ` — resolvida AAAA-MM-DD`.

### dados.md
```
## R-003 · 2026-11-19 · WER do Parakeet no set PT-PT
- valor: 7.8% WER (n=1200)
- fonte: `python eval.py --set ptpt` → results/wer.json
- tarefa: asr-pipeline
- sessão: sessoes/2026-11-19_claude-1a2b3c4d.md
```

### duvidas.md
```
- [ ] Q-005 · 2026-11-19 · Normalizar números por extenso no texto alvo?
  - suposição adotada: sim, normalizei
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
