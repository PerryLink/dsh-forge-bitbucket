<div align="center">

# dsh-forge-bitbucket

**DSH 0.4.x용 Bitbucket Cloud(bitbucket.org, REST API 2.0) Forge 공급자 플러그인**

DSH 0.4.x · v0.1.7 · Forge Provider · 런타임 의존성 없음

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · **한국어** · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-bitbucket`(Cordis ID: `perrylink-forge-bitbucket`)는 DSH 0.4.x `ctx.forge`용 Bitbucket Cloud(`bitbucket.org`, REST API 2.0) 공급자입니다. 12자리 단축 커밋 해시의 40자리 전체 SHA 변환(LRU 캐시), `mergeability/checks` 조회, 고정 diff 링크 추적 및 HTTP `202` 비동기 병합 폴링을 지원합니다.

## 핵심 기능

- **필수 `ForgeProvider` 완비**: PR 조회, diff, 파일 읽기, `markReady`, `merge` 메서드를 모두 구현합니다.
- **확장 훅 지원**: `fetchChecks`, `readDescription`, `snapshotBatchSize`를 제공합니다.
- **Bitbucket Cloud 특성 처리**: 단축 해시 전체 SHA 해석, `mergeability/checks` 평가, 신뢰된 `links.diff` / `links.diffstat` 추적, `202` 비동기 병합 폴링을 수행합니다.
- **최신 인증 모드**: `bearer`(기본 `BITBUCKET_TOKEN`)와 `basic`(`BITBUCKET_EMAIL` + 범위 지정 API 토큰)을 지원하며 폐지된 앱 비밀번호를 거부합니다.

## 통합 인터페이스

| 계층 | 지원 메서드 | 설명 |
| --- | --- | --- |
| 좌표 파싱 | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | `bitbucket.org` 원격 주소와 PR URL을 정규화합니다. |
| PR 읽기·파일 | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | PR 상태, `mergeability/checks`, diff 및 파일을 조회합니다. |
| PR 쓰기 | `markReady`, `merge` | 드래프트 해제 및 `202` 비동기 폴링 병합을 수행합니다. |
| 선택 확장 | `fetchChecks`, `readDescription`, `snapshotBatchSize` | 커밋 상태, PR 설명, 배치 크기를 제공합니다. |

## 설치

요구 사항: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (순수 ESM, 런타임 의존성 없음).

```bash
dsh plugin --profile <name> add dsh-forge-bitbucket
```

기본 `bearer` 인증에는 `BITBUCKET_TOKEN`을 설정하고, `basic` 모드에서는 `BITBUCKET_EMAIL`과 범위 지정 API 토큰을 사용하세요.

## 설정

| 키 | 기본값 | 설명 |
| --- | --- | --- |
| `hosts` | `["bitbucket.org"]` | 허용되는 Bitbucket Cloud 호스트 목록입니다. |
| `tokenEnv` | `"BITBUCKET_TOKEN"` | 액세스 토큰을 읽을 환경 변수 이름입니다. |
| `authMode` | `"bearer"` | 인증 방식(`"bearer"` 또는 `"basic"`). |
| `emailEnv` | `"BITBUCKET_EMAIL"` | `basic` 모드에서 Atlassian 이메일을 읽을 환경 변수입니다. |
| `apiBaseUrl` | `undefined` | 테스트 또는 게이트웨이용 사용자 지정 REST API 기본 URL입니다. |
| `timeoutMs` | `15000` | 요청당 HTTP 타임아웃(밀리초)입니다. |

폴링·캐시·페이지네이션 설정은 [docs/configuration.md](docs/configuration.md)를 참고하세요.

## 보안 및 개인정보

- **최신 자격 증명 전용**: 폐지된 구 앱 비밀번호는 지원하지 않으며 토큰은 URL·로그에 노출되지 않습니다.
- **고정 diff 엔드포인트**: 신뢰된 Bitbucket API 호스트의 `links.diff`와 `links.diffstat`만 추적합니다.
- **검증 경계**: 로컬 모의 테스트, 실제 `ForgeService` 통합 테스트 및 익명 읽기 프로브는 통과했으나 실제 워크스페이스 쓰기는 미검증 상태입니다.

## 문서 및 라이선스

- 중국어 마켓 안내: [docs/MARKET-zh.md](docs/MARKET-zh.md)
- 영문 마켓 안내: [docs/MARKET-en.md](docs/MARKET-en.md)
- 스크린샷 스토리보드: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- 상세 설정 및 생태계: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- 라이선스: Apache-2.0, [LICENSE](LICENSE) 참조
