#!/usr/bin/env python3
"""Checagem SINTÁTICA de arquivos Swift (tree-sitter). Não faz type-check. Uso: python3 swiftsyntax.py arquivo.swift ..."""
import sys, tree_sitter as ts, tree_sitter_swift as tss
p = ts.Parser(ts.Language(tss.language()))
bad = 0
def walk(n, path):
    global bad
    if n.type == "ERROR" or n.is_missing:
        bad += 1
        print(f"{path}:{n.start_point[0]+1}:{n.start_point[1]+1}: erro de sintaxe perto de: {n.text[:60]!r}")
        return
    for c in n.children:
        walk(c, path)
for f in sys.argv[1:]:
    walk(p.parse(open(f, "rb").read()).root_node, f)
print("ok" if not bad else f"{bad} erro(s)")
sys.exit(1 if bad else 0)
