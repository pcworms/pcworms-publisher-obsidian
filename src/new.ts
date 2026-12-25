import { MarkdownView, type App } from 'obsidian';
import { Line } from './modals';

const DIR = 'pcworms';   // همان پوشه‌ای که نوشته‌های سایت در آن می‌آیند

/** قالب نوشته‌ی تازه. راهنماها میان %% هستند؛ سایت آن‌ها را هرگز منتشر نمی‌کند. */
const top = (title: string) => `---
title: ${JSON.stringify(title)}
slug: ""
summary: ""
categories: []
tags: []
cover: ""
draft: false
---
%% این راهنماها روی سایت نمی‌آیند و می‌شود پاکشان کرد. slug آخر نشانی نوشته است؛ خالی بماند، از عنوان ساخته می‌شود. %%

`;
const rest = `

%%more%%

%% چند خط بالای این نشانه روی کارت صفحه‌ی اول می‌آید: نوشته درباره‌ی چیست و به چه دردی می‌خورد. بقیه‌ی متن از اینجا به بعد است. %%

## بخش اول

%% عکس را همین‌جا بچسبان. ترمینال، کد و جعبه‌ی نکته با فرمان‌های «درج …» می‌آیند. %%

## جمع‌بندی

`;

/** عنوان را می‌پرسد، یادداشت را با قالب می‌سازد و مکان‌نما را جای شروع متن می‌گذارد. */
export async function newPost(app: App) {
  const ask = new Line(app, 'نوشته‌ی جدید', 'عنوان نوشته', 'بساز');
  ask.open();
  const title = await ask.answer;
  if (!title) return;
  const { vault, workspace } = app, name = title.replace(/[\\/:*?"<>|#^\[\]\s]+/g, ' ').replace(/^[ .]+/, '').slice(0, 80).trim() || 'نوشته';
  if (!vault.getAbstractFileByPath(DIR)) await vault.createFolder(DIR);
  let path = `${DIR}/${name}.md`;
  for (let i = 2; vault.getAbstractFileByPath(path); i++) path = `${DIR}/${name} ${i}.md`;
  const head = top(title), file = await vault.create(path, head + rest), leaf = workspace.getLeaf();
  await leaf.openFile(file, { state: { mode: 'source' } });
  if (!(leaf.view instanceof MarkdownView)) return;
  const ed = leaf.view.editor;
  ed.setCursor(ed.offsetToPos(head.length));
  ed.focus();
}
