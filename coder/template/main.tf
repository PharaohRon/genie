# A Coder workspace that opens Genie as an app. Push it with:
#   coder templates push genie --directory coder/template

terraform {
  required_providers {
    coder = {
      source  = "coder/coder"
      version = ">= 2.4"
    }
    docker = {
      source  = "kreuzwerker/docker"
      version = "~> 3.0"
    }
  }
}

variable "repo_url" {
  type        = string
  description = "Git address of the Genie repository."
  default     = "https://github.com/PharaohRon/genie.git"
}

variable "github_auth_id" {
  type        = string
  description = "ID of the GitHub external auth on your Coder deployment. Needed while the repository is private. Leave empty for a public one."
  default     = ""
}

variable "docker_socket" {
  type        = string
  description = "Docker address, such as unix:///var/run/docker.sock. Leave empty for the default."
  default     = ""
}

provider "docker" {
  host = var.docker_socket != "" ? var.docker_socket : null
}

data "coder_provisioner" "me" {}
data "coder_workspace" "me" {}
data "coder_workspace_owner" "me" {}

data "coder_external_auth" "github" {
  count = var.github_auth_id == "" ? 0 : 1
  id    = var.github_auth_id
}

resource "coder_agent" "main" {
  arch = data.coder_provisioner.me.arch
  os   = "linux"
  dir  = "/home/pwuser/genie"

  startup_script = <<-EOT
    set -e
    cd ~
    if [ ! -d genie/.git ]; then
      git clone "$GENIE_REPO" genie
    fi
    cd genie
    npm ci --no-fund --no-audit
    nohup node bin/genie.js serve > ~/genie.log 2>&1 &
  EOT

  env = {
    GENIE_REPO = var.repo_url
  }
}

resource "coder_app" "genie" {
  agent_id     = coder_agent.main.id
  slug         = "genie"
  display_name = "Genie"
  icon         = "/emojis/1f9de.png"
  url          = "http://localhost:4600"
  subdomain    = false
  share        = "owner"

  healthcheck {
    url       = "http://localhost:4600/healthz"
    interval  = 5
    threshold = 12
  }
}

resource "docker_volume" "home" {
  name = "coder-${data.coder_workspace.me.id}-home"
  lifecycle {
    ignore_changes = all
  }
}

resource "docker_container" "workspace" {
  count    = data.coder_workspace.me.start_count
  image    = "mcr.microsoft.com/playwright:v1.66.1-noble"
  name     = "coder-${data.coder_workspace_owner.me.name}-${lower(data.coder_workspace.me.name)}"
  hostname = data.coder_workspace.me.name
  user     = "pwuser"
  init     = true
  # Chromium needs more shared memory than Docker's 64 MB default.
  shm_size   = 1024
  entrypoint = ["sh", "-c", replace(coder_agent.main.init_script, "/localhost|127\\.0\\.0\\.1/", "host.docker.internal")]
  env        = ["CODER_AGENT_TOKEN=${coder_agent.main.token}"]

  host {
    host = "host.docker.internal"
    ip   = "host-gateway"
  }

  volumes {
    container_path = "/home/pwuser"
    volume_name    = docker_volume.home.name
  }
}
