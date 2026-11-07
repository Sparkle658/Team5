# Azure for Students 배포 안내

GitHub Actions 자동 배포를 설정한 뒤에는 [자동 배포 안내](auto-deploy.md)를 따른다.
활성 코드는 `team5-deploy/current`가 가리키므로 아래 최초 설치용 고정 경로에
코드를 복사하는 것만으로는 자동 배포 이후의 서비스가 업데이트되지 않는다.

현재 Team5 코드를 Ubuntu VM 한 대에 올리는 절차다. FastAPI·분석 작업자·SQLite·영상 폴더를 같은 VM에 둔다. PostgreSQL을 새로 만들지 않는다. 실제 Azure 리소스 생성·서버 실행·모델 추론은 이 문서 작성 중 수행하지 않았다.

## 1. 학생 구독과 비용 한도 확인

Azure 포털에서 **구독 → Azure for Students**가 활성인지 확인하고 Education 화면에서 남은 크레딧을 확인한다. 학생 인증 완료와 특정 VM의 무료 사용 가능 여부는 별개다.

- 종량제(Pay-As-You-Go)로 업그레이드하거나 **지출 한도 해제**를 하지 않는다. 크레딧형 구독의 지출 한도는 크레딧 소진 시 서비스를 중단시키는 장치다. [공식 설명](https://learn.microsoft.com/en-us/azure/cost-management-billing/manage/spending-limit)
- 생성 화면의 월 예상 금액은 현금 결제 여부와 별개로 **크레딧 소비량**이다. VM 외에도 디스크·공용 IPv4·스냅샷·초과 전송량이 사용량에 포함될 수 있다.
- Cost Management에서 예산·알림을 설정할 수 있다. 예산 알림은 자동으로 서버를 멈추지 않으므로 지출 한도를 대신하지 않는다. [예산 알림](https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/tutorial-acm-create-budgets)
- 학생 혜택의 $100은 12개월 동안 사용할 수 있는 크레딧이지, 모든 크기의 서버를 12개월 무료로 계속 실행한다는 뜻이 아니다. [학생 혜택](https://azure.microsoft.com/en-us/free/students/)

## 2. VM 생성 — Azure 웹 화면

포털 검색창에서 **가상 머신 → 만들기 → Azure 가상 머신**으로 이동한다.

| 항목 | 설정 |
| --- | --- |
| 구독 | Azure for Students |
| 리소스 그룹 | 새로 만들기: `team5-mvp-rg` |
| 가상 머신 이름 | `team5-api` |
| 지역 | Korea Central 우선. 학생 구독에서 허용되지 않으면 사용 가능한 지역과 요금을 확인 |
| 가용성 | 별도 가용성 중복 구성 없음, VM 한 대 |
| 이미지 | Canonical **Ubuntu Server 24.04 LTS, x64**; 추가 유료 소프트웨어 이미지 제외 |
| 크기 | 시작 후보: **Standard_B2als_v2, 2 vCPU / RAM 4GiB** |
| 인증 | SSH 공개 키 |
| 사용자 이름 | **azureuser** — 아래 명령과 일치시킴 |
| SSH 키 | 새 키 쌍 생성, 이름 `team5-vm_key` |
| OS 디스크 | 영구 Managed Disk, Standard SSD, 우선 64GiB. 영상 축적에 따라 용량 확인 |
| 공용 IP | Standard / Static IPv4 |
| 부가 기능 | 유료 관리 서비스·Bastion·로드밸런서는 이 구성에 필요 없음 |

현재 코드가 Python 3.12를 요구하므로 Ubuntu 24.04 기준으로 안내한다. ARM 이미지를 선택하면 이 가이드의 패키지 호환성 전제가 달라진다.

**B2ats_v2는 1GiB, B2als_v2는 4GiB이므로 이름을 구별한다.** 4GiB가 현재 RTMPose 작업에 충분한지는 실제 영상으로 확인해야 한다. B 계열은 CPU 크레딧 방식이라 연속 분석 시 처리 속도가 낮아질 수 있다. 이 VM이 무료 사용량 대상이라고 가정하지 말고 크레딧 차감 예상액을 확인한다. [공식 사양](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/basv2-series)

크기 선택에서 할당량 부족·사용 불가가 표시되면 더 비싼 기본 사양을 그대로 생성하지 말고 지역·사용 가능한 크기를 먼저 확인한다.

### 네트워크 포트

VM의 네트워크 보안 그룹(NSG)에서 다음 인바운드 규칙을 사용한다.

| 포트 | 허용 대상 | 용도 |
| --- | --- | --- |
| TCP 22 | 서버를 관리하는 내 인터넷 공인 IP/32 | SSH 접속 |
| TCP 80 | Internet | HTTPS 인증서 발급·HTTP 리디렉션 |
| TCP 443 | Internet | 앱 API HTTPS |
| TCP 8000 | 외부 허용 규칙을 추가하지 않음 | VM 내부의 Caddy → FastAPI 통신 |

SSH의 ‘내 IP’는 맥의 `172.*`/`192.168.*` 주소가 아니라 현재 인터넷 공인 IP다. 집·학교를 옮겨 SSH가 막히면 이 규칙의 소스 IP를 갱신한다. 기본 22번 Any 허용 규칙을 남긴 채 제한 규칙만 추가하지 않는다.

검토 화면의 예상 비용을 확인하고 생성한다. 내려받은 `.pem` 파일은 맥에 보관하며 코드나 팀 단체 채팅에 올리지 않는다. 이 단계는 사용자가 직접 수행한다. [VM 생성 공식 안내](https://learn.microsoft.com/en-us/azure/virtual-machines/linux/quick-create-portal)

## 3. DNS 주소 만들기 — Azure 웹 화면

VM 개요의 **공용 IP 주소 → 구성 → DNS 이름 레이블**에서 다른 사람이 쓰지 않는 영문 소문자·숫자·하이픈 조합을 입력하고 저장한다. 예: `team5-motion-01`이 이미 사용 중이면 숫자를 바꾼다.

포털에 표시되는 완성된 DNS 이름을 복사한다. Azure 설정에 따라 이름에 추가 부분이 붙을 수 있으므로 직접 조합하지 않는다. 예를 들면 `team5-motion-example.koreacentral.cloudapp.azure.com` 형태다. 이 DNS 레이블을 사용하면 별도의 도메인을 구입하지 않아도 된다. 공용 IP 리소스 사용료는 별개다. [Azure DNS 이름 설정](https://learn.microsoft.com/en-us/azure/virtual-machines/create-fqdn)

이후 필요한 정보는 **공용 IP**, **완성된 DNS 이름**, **SSH 키 파일 경로** 세 가지다.

## 4. VM 접속 — 내 맥 터미널

아래 예시의 IP와 키 파일 경로를 실제 값으로 수정한다. 이 변수는 맥 터미널 세션 안에서 사용한다.

```bash
TEAM5_VM_IP='VM의_공용_IP'
TEAM5_SSH_KEY="$HOME/Downloads/team5-vm_key.pem"
chmod 400 "$TEAM5_SSH_KEY"
ssh -i "$TEAM5_SSH_KEY" "azureuser@$TEAM5_VM_IP"
```

SSH 접속 후 프롬프트가 `azureuser@team5-api` 형태로 바뀌면 그 안의 명령은 **Azure VM에서 실행**된다.

VM에서 기본 패키지와 폴더를 준비한다.

```bash
sudo apt-get update
sudo apt-get install -y python3.12 python3.12-venv ffmpeg libgl1 libglib2.0-0t64 fonts-nanum rsync curl caddy
mkdir -p /home/azureuser/Team5
sudo install -d -m 700 -o azureuser -g azureuser /srv/team5/data /srv/team5/models
```

Caddy는 HTTPS와 API 전달을 담당한다. Ubuntu 24.04 패키지 저장소에서 제공된다. [Ubuntu 패키지 정보](https://packages.ubuntu.com/noble/caddy)

## 5. 현재 코드 전송 — 내 맥 터미널

현재 로그인·회원탈퇴·공용 실행 코드에는 아직 Git에 커밋하지 않은 변경이 있다. 따라서 기존 GitHub 저장소를 clone하는 것만으로 최신 코드가 모두 들어간다고 가정하지 않는다. 아래는 **현재 맥의 코드**를 전송한다. 실행 중인 SSH 화면이라면 `exit`로 맥 터미널에 돌아온다.

```bash
cd /Users/ahntaeju/project/Team5
rsync -av --exclude '__pycache__/' --exclude 'sample/' \
  -e "ssh -i $TEAM5_SSH_KEY" \
  backend analysis configs scripts pyproject.toml \
  "azureuser@$TEAM5_VM_IP:/home/azureuser/Team5/"
```

`configs/models.json`도 필요하므로 `configs`를 빼지 않는다. 맥의 `.venv`, `.env`, 프런트엔드 `node_modules`는 서버로 복사하지 않는다. 프런트엔드는 팀원 컴퓨터에서 기존 Expo 방식으로 실행한다.

### 기존 회원·영상도 옮길 경우 — 최초 시작 전 한 번만

기본 안내대로 코드만 전송하면 Azure에 새 DB가 만들어진다. 기존 회원·기록까지 유지하려면 다음을 **새 서버가 아직 빈 상태일 때만** 수행한다.

1. 맥에서 실행 중인 API·작업자를 모두 종료하고 기록 변경을 멈춘다.
2. Azure 서버는 아직 시작하지 않는다. 이미 기록이 생긴 서버에는 덮어쓰지 않는다.
3. 맥에서 `data/` 전체를 복사한다. DB 파일 하나만 복사하면 영상·분석 파일이나 WAL 내용을 놓칠 수 있다.

```bash
cd /Users/ahntaeju/project/Team5
rsync -av -e "ssh -i $TEAM5_SSH_KEY" data/ "azureuser@$TEAM5_VM_IP:/srv/team5/data/"
```

이 명령은 실제 회원 정보·영상·과거 백업도 Azure로 전송하므로 자료를 옮길 의도가 있을 때만 실행한다. 맥 원본은 삭제하지 않는다. 이후 모든 앱은 Azure 주소를 사용하여 새 기록이 두 DB에 나뉘지 않게 한다. DB를 옮기면 기존 계정으로 다시 로그인할 수 있지만, 회원별 로컬 초안은 서버 주소가 달라 자동으로 옮겨지지 않는다.

## 6. Python 환경·모델 설치 — VM 터미널

맥에서 다시 접속한다.

```bash
ssh -i "$TEAM5_SSH_KEY" "azureuser@$TEAM5_VM_IP"
```

이후 VM에서 실행한다.

```bash
cd /home/azureuser/Team5
python3.12 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -e '.[backend]'
.venv/bin/python -m analysis.setup_models --model-dir /srv/team5/models
```

Linux에서 현재 고정된 Python 패키지 버전의 설치·추론은 아직 검증하지 않았다. `No matching distribution`, 모델 다운로드·체크섬 오류가 발생하면 해당 명령에서 멈추고 오류를 확인한다. 임의로 다른 모델이나 패키지 버전으로 대체하지 않는다.

설정 파일을 만든다. 아래 명령은 새 서버의 첫 설정용이다. 기존 설정이 있다면 덮어쓰기 대신 내용을 편집한다.

```bash
cat > /home/azureuser/Team5/.env.server <<'EOF'
TEAM5_DATA_DIR=/srv/team5/data
TEAM5_MODEL_DIR=/srv/team5/models
TEAM5_HOST=127.0.0.1
TEAM5_PORT=8000
EOF
```

데이터는 `/srv/team5/data`에 저장한다. VM의 임시 디스크나 `/tmp`에는 저장하지 않는다. 외부 접속은 Caddy를 거치므로 FastAPI는 `127.0.0.1:8000`에만 연결한다.

## 7. API·분석 작업자 자동 시작 — VM 터미널

systemd 서비스를 등록하면 SSH를 끊거나 맥을 꺼도 서버가 계속 실행되고, VM 재부팅 후에도 시작된다. 기존 실행기를 서비스로 사용하는 구성이다.

```bash
sudo tee /etc/systemd/system/team5.service >/dev/null <<'EOF'
[Unit]
Description=Team5 API and analysis worker
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
User=azureuser
Group=azureuser
WorkingDirectory=/home/azureuser/Team5
Environment=PYTHONUNBUFFERED=1
ExecStart=/home/azureuser/Team5/.venv/bin/python /home/azureuser/Team5/scripts/serve_team.py
Restart=on-failure
RestartSec=10
KillMode=mixed
TimeoutStopSec=30
UMask=0077

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now team5
```

사용자 확인 명령:

```bash
sudo systemctl status team5 --no-pager
sudo journalctl -u team5 -n 100 --no-pager
curl http://127.0.0.1:8000/health
```

마지막 응답이 `{"status":"ok"}`여야 한다. 모델은 실제 분석 요청에서 초기화되므로 health 성공만으로 추론까지 성공했다고 판단하지 않는다. 분석 작업자는 하나이며 영상은 순차 처리한다.

## 8. HTTPS 설정 — VM 터미널

다음 변수에 3단계에서 복사한 **실제 DNS 이름**을 입력한다. `https://`나 경로를 넣지 않는다.

```bash
TEAM5_API_DOMAIN='포털에서_복사한_DNS_이름'
sudo tee /etc/caddy/Caddyfile >/dev/null <<EOF
$TEAM5_API_DOMAIN {
    reverse_proxy 127.0.0.1:8000
}
EOF
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl enable --now caddy
sudo systemctl reload caddy
```

DNS가 VM의 공용 IP를 가리키고 NSG의 80·443번이 허용돼 있어야 Caddy가 공개 인증서를 발급받을 수 있다. Caddy는 인증서 갱신과 HTTP→HTTPS 이동을 처리한다. [Caddy HTTPS 안내](https://caddyserver.com/docs/automatic-https)

맥·휴대폰 브라우저에서 `https://실제_DNS_이름/health`를 열어 응답을 확인한다. 실패 시 VM에서 다음 로그를 확인한다.

```bash
sudo journalctl -u caddy -n 100 --no-pager
```

로그인 API를 외부 HTTP로 직접 호출하거나 인증서 검증을 끄는 방식으로 우회하지 않는다. 외부에 8000번 포트를 열 필요는 없다. 기존 설정의 로그인 시도 제한은 프록시 뒤에서 팀 요청을 같은 접속 IP로 셀 수 있으므로 429가 나오면 제한 시간을 기다린다. 더 큰 운영 규모에서는 신뢰하는 프록시의 IP 전달 설정을 별도로 정리한다.

## 9. 팀원 앱 연결 — 각 팀원 컴퓨터

같은 최신 프런트엔드 코드를 사용한다. 각자의 `frontend/.env`를 다음처럼 바꾼다.

```env
EXPO_PUBLIC_API_URL=https://실제_DNS_이름
```

`:8000`을 붙이지 않는다. 기본 HTTPS 443번으로 연결한다.

```bash
cd frontend
npm install
npm start -- --clear
```

Expo Go에서 QR을 스캔한다. 앱 번들 연결에 터널이 필요하면 기존처럼 `npm start -- --tunnel ngrok --clear`를 쓸 수 있지만 백엔드 주소는 Azure HTTPS 주소를 그대로 유지한다.

각 팀원이 자신의 컴퓨터에서 Expo를 실행하면 내 맥을 끌 수 있다. 내 맥에서 실행한 하나의 Expo 개발 서버를 팀원 모두가 사용하는 경우, 백엔드는 Azure에 있어도 그 Expo 개발 서버는 별도로 필요하다. 앱을 독립 실행 파일로 배포하는 단계는 이번 VM 배포에 포함되지 않는다.

## 10. 확인·운영·백업

사용자가 확인할 순서:

1. 휴대폰에서 HTTPS `/health` 확인.
2. 회원 A 가입/로그인 → 증상만 저장 → 재조회.
3. 짧은 영상 업로드 → 대기 → 분석 완료/실패 사유 확인.
4. 회원 B 로그인 시 A 기록이 보이지 않는지 확인.
5. SSH 접속을 종료한 뒤에도 앱에서 기록을 조회할 수 있는지 확인.
6. 가입·설정·보고서·탈퇴와 실제 분석 속도·메모리 사용량 확인.

배포 뒤 코드 변경을 전송할 때에는 서비스를 잠시 중지하고, 5단계 코드 전송 후 서버에서 설치·재시작한다. **기존 `/srv/team5/data`를 다시 덮어쓰지 않는다.**

```bash
sudo systemctl stop team5
# 맥에서 코드 전송 완료 후 VM에서:
cd /home/azureuser/Team5
.venv/bin/python -m pip install -e '.[backend]'
sudo systemctl start team5
```

최소한 중요한 실험 후에는 서비스 중지 상태에서 맥으로 자료를 백업한다. 아래는 맥 터미널에서 실행하며 매번 새 이름의 폴더를 사용한다.

```bash
ssh -i "$TEAM5_SSH_KEY" "azureuser@$TEAM5_VM_IP" 'sudo systemctl stop team5'
TEAM5_BACKUP_DIR="$HOME/Team5-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$TEAM5_BACKUP_DIR"
rsync -av -e "ssh -i $TEAM5_SSH_KEY" "azureuser@$TEAM5_VM_IP:/srv/team5/data/" "$TEAM5_BACKUP_DIR/"
ssh -i "$TEAM5_SSH_KEY" "azureuser@$TEAM5_VM_IP" 'sudo systemctl start team5'
```

복사가 실패해도 원본을 삭제하지 않고, 마지막 시작 명령으로 서비스를 다시 켠다. 백업에는 회원·영상·가명 연구 자료가 포함되므로 공개 저장소에 넣지 않는다. 이 방법은 수동 백업이며 자동 주기 백업이 구성된 것은 아니다.

## 11. 돈을 쓰지 않기 위한 종료 방법

실험 시간 외에는 Azure 포털에서 VM의 **중지 → 중지됨(할당 취소됨)** 상태를 확인한다. 운영체제에서 종료만 하거나 프로세스만 중지하는 것으로 VM 계산 요금이 반드시 멈추는 것은 아니다. 할당 취소 후에도 디스크·공용 IP 등 남은 리소스 비용은 계속 발생할 수 있다. [VM 상태별 과금](https://learn.microsoft.com/en-us/azure/virtual-machines/states-billing)

프로젝트 종료 시에는 먼저 연구 자료 백업을 확인하고, 더 이상 필요 없는 `team5-mvp-rg` 리소스 그룹을 삭제한다. 삭제하면 VM·디스크·저장된 자료가 없어질 수 있으므로 실행 전에 리소스 목록을 확인한다. 학생 크레딧 소진 전에 백업해야 한다.

## 현재 미확인 사항

포털 링크만으로 실제 구독 잔액·VM 할당량·선택 지역 요금을 확인한 것은 아니다. 서버 생성·리소스 비용 발생·패키지 설치·마이그레이션·기기 테스트는 사용자가 수행한다. 이 문서는 현재 코드와 공식 문서를 기준으로 작성한 절차이며 Linux 실제 추론 성능을 검증한 결과가 아니다.
