# Run Genie as a Coder template

This template makes a Docker workspace with a Genie button on its page. It runs websites only. For Android apps, use a [virtual machine](nixos/README.md). It needs a Coder deployment that can start Docker containers.

```sh
coder templates push genie --directory coder/template
coder create my-genie --template genie
```

Wait for the app to turn healthy, then click **Genie**. The first start downloads the browser image, so it takes longer than the next ones.

## While the repository is private

The workspace has to clone the repository, so it needs GitHub access. If your deployment has GitHub set up as [external auth](https://coder.com/docs/admin/external-auth), pass its ID:

```sh
coder templates push genie --directory coder/template --variable github_auth_id=github
```

## Add Genie to a template you already have

Copy the `coder_app` block from [main.tf](template/main.tf), and start Genie from your agent's startup script:

```sh
cd ~/genie && nohup npm start > ~/genie.log 2>&1 &
```

The image also needs Node 22 and the libraries Chromium uses. `npm run setup` installs those on Debian and Ubuntu.
