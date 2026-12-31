# youtube-summary-viewer

Consolidated Manager HTML（YouTube/RSS要約ビューア）の閲覧用公開ページ。

## 公開の仕組み

- `index.html` を更新して `main` ブランチへ push すると、GitHub Actions が自動でGitHub Pagesへ反映します
- ページには `noindex` 設定がされており、検索エンジンにはインデックスされません（URLを知っている人のみ閲覧可能）
- 公開URL: リポジトリの Settings > Pages で確認できます（`https://ochi1216.github.io/youtube-summary-viewer/`）

## 更新手順（自宅PC側）

1. `consolidated_html_summary_manager.py` を実行し、`_Consolidated_Manager.html` を生成する
2. このリポジトリのフォルダに `index.html` としてコピーする
3. `git add index.html && git commit -m "update" && git push`

## 本人だけが見られるページへの移行(2026-12-31〜、移行中)

- `main` へ push すると、GitHub Actions(`.github/workflows/cloudflare.yml`)が Cloudflare の Worker `summary-viewer` にも届けます。更新の手順は上と同じです
- 本人確認は Cloudflare Access と、Worker の中の確認(`worker/access.js`)の二重です。設定が1つでも空なら、だれにも中身を返しません
- 届けるのは `scripts/build_dist.mjs` の一覧のファイルだけです。新しいページを足すときは、この一覧と `worker/index.js` の `ROUTES` の両方に書きます
- 届けたあと、ログインなしで中身が出ないことを `scripts/check_locked.mjs` が確かめます
- GitHub の Secrets: `CLOUDFLARE_API_TOKEN`・`CLOUDFLARE_ACCOUNT_ID`・`ALLOW_EMAIL`。値をファイルや記録に書かないこと
- `hikkoshi.html`: 既読と設定を、古い URL から新しい URL へ写すページ
- テスト: `npm test`
