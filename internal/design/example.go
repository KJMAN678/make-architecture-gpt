package design

import (
	"encoding/json"
	"fmt"
)

// SeedExample writes ordinary, editable files only into a newly created sample.
func (s *Store) SeedExample() error {
	write := func(kind, id string, data any) error {
		b, err := json.Marshal(data)
		if err != nil {
			return err
		}
		c := Change{Kind: kind, ID: id, Data: b}
		if kind == Features {
			c.Version = Version(nil)
		}
		_, err = s.Save(c)
		return err
	}
	if err := write(Features, Features, Outline{Markdown: "## ユーザー認証\n- メールアドレスでログインしたい\n- 共用端末でも安心して使えるようにログアウトしたい\n"}); err != nil {
		return err
	}
	for i, pair := range [][2]string{{"ログイン", loginHTML}, {"本棚", shelfHTML}} {
		if err := write(MockupKind, fmt.Sprintf("SCR-%03d", i+1), Mockup{pair[0], pair[1]}); err != nil {
			return err
		}
	}
	for i, verb := range []string{"ログイン", "ログアウト"} {
		id := fmt.Sprintf("REQ-%03d", i+1)
		api := fmt.Sprintf("API-%03d", i+1)
		ctl := fmt.Sprintf("CTL-%03d", i+1)
		first, second := "SCR-001", "SCR-002"
		page, dest := "ログイン", "本棚"
		route := "/login"
		reason := "お気に入りの本を自分の本棚で管理するため"
		method := "メールアドレスとパスワードで本人を確認する"
		action := "認証に成功したら本棚を表示する"
		button := "ログイン"
		if i == 1 {
			first, second = second, first
			page, dest = dest, page
			route = "/logout"
			reason = "共用端末で他の人に本棚を見られないようにするため"
			method = "ログアウト前に確認ダイアログを表示する"
			action = "利用者のセッションを終了し、ログイン画面に戻る"
			button = "ログアウトを確認"
		}
		req := Requirement{FeatureID: "FN-001", Title: verb + "したい", Reason: reason, Sections: []Section{{
			ID: fmt.Sprintf("SUB-%03d", i+1), Title: verb + "操作を行う", Reason: reason,
			Specs: []Spec{
				{ID: fmt.Sprintf("SPEC-%03d", 2*i+1), Text: method, Screens: []string{first}},
				{ID: fmt.Sprintf("SPEC-%03d", 2*i+2), Text: action, Screens: []string{first, second}, APIs: []string{api}, Tables: []string{"TBL-001", "TBL-002"}},
			},
		}}}
		if err := write(RequirementKind, id, req); err != nil {
			return err
		}
		graph := Graph{Nodes: []Node{
			{ID: "ACT-001", Type: "actor", Name: "読者"},
			{ID: first, Type: "screen", Name: page},
			{ID: api, Type: "api", Name: verb, Method: "POST", Path: route, Summary: action},
			{ID: ctl, Type: "control", Name: verb + "処理"},
			{ID: "TBL-001", Type: "table", Name: "ユーザー"},
			{ID: "TBL-002", Type: "table", Name: "セッション"},
			{ID: second, Type: "screen", Name: dest},
		}, Edges: []Edge{{"ACT-001", first, "開く"}, {first, api, button}, {api, ctl, ""}, {ctl, "TBL-001", "参照"}, {ctl, "TBL-002", "更新"}, {ctl, second, "完了"}}}
		if err := write(GraphKind, id, graph); err != nil {
			return err
		}
	}
	if err := write(TableKind, "TBL-001", Table{Name: "ユーザー", Columns: []Column{
		{ID: "COL-001", Name: "ユーザーID", Type: "整数", PK: true, Required: true},
		{ID: "COL-002", Name: "メールアドレス", Type: "文字列", Required: true, Unique: true},
		{ID: "COL-003", Name: "表示名", Type: "文字列", Required: true},
	}}); err != nil {
		return err
	}
	return write(TableKind, "TBL-002", Table{Name: "セッション", Columns: []Column{
		{ID: "COL-001", Name: "セッションID", Type: "文字列", PK: true, Required: true},
		{ID: "COL-002", Name: "ユーザーID", Type: "整数", Required: true, RefTable: "TBL-001", RefColumn: "COL-001", Cardinality: "1:N"},
		{ID: "COL-003", Name: "有効期限", Type: "日時", Required: true},
	}})
}

const demoStyle = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box}body{background:#f6f3eb;color:#292b29;font:14px system-ui;margin:0}main{max-width:760px;margin:0 auto;padding:36px 24px}header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #dad8d2;padding-bottom:24px}strong{font:700 26px Georgia;letter-spacing:-1px}section,dialog{padding:30px;background:white;border-radius:14px;border:1px solid #e2ddd1}section{max-width:380px;margin:30px auto}h1{font-size:23px;margin:0 0 26px}input{padding:12px;width:100%;margin:7px 0 20px;border:1px solid #ccc;border-radius:7px}button,a{display:inline-block;cursor:pointer;border-radius:7px;border:none;padding:10px 16px;background:#e5dfd1;color:#373731;text-decoration:none;font:inherit}a,button[aria-selected=true]{background:#364c3c;color:white}p{line-height:1.8}article{display:flex;gap:20px;flex-wrap:wrap;padding:30px 0}aside{box-shadow:0 5px 12px #0002;color:#fcf7e6;width:146px;height:200px;border-left:6px solid #0002;padding:16px;font:600 20px/1.6 serif;letter-spacing:2px}dialog::backdrop{background:#1115}</style>`
const loginHTML = demoStyle + `<title>ログイン</title><main><header><strong>Libris.</strong>読書ノート</header><section><h1>おかえりなさい</h1>
<label>メールアドレス<input type=email value="reader@example.com"></label><label>パスワード<input type=password value="sample"></label>
<a style="width:100%;text-align:center" href="SCR-002.html">ログイン</a></section></main></html>`
const shelfHTML = demoStyle + `<title>本棚</title><main><header><strong>Libris.</strong><button onclick="document.querySelector('dialog').showModal()">ログアウト</button></header>
<h1 style="margin-top:32px">わたしの本棚</h1><button aria-selected="true" onclick="show(0)">読書中</button> <button onclick="show(1)">読みたい</button>
<article><aside style="background:#ac592d">星をたどる旅</aside><aside style="background:#495760">静かな都市</aside></article>
<article style="display:none"><aside style="background:#68826d">森の記憶</aside></article>
<dialog><p>ログアウトしますか？</p><button onclick="this.closest('dialog').close()">キャンセル</button> <a href="SCR-001.html">ログアウトする</a></dialog>
<script>function show(i){document.querySelectorAll('article').forEach((el,j)=>el.style.display=i===j?'flex':'none');document.querySelectorAll('main>button').forEach((el,j)=>el.setAttribute('aria-selected',i===j))}</script></main></html>`
