// API 키를 이 PC의 윈도우 계정으로 암호화해 둔다. 설정 파일이나 기록 폴더에는 넣지 않는다.
const fs = require('node:fs');
const path = require('node:path');

function createKeyStore(file, safeStorage) {
  return {
    available: () => safeStorage.isEncryptionAvailable(),
    has: () => fs.existsSync(file),
    get() {
      if (!fs.existsSync(file)) throw new Error('설정에서 API 키를 먼저 넣어 주세요.');
      try {
        return safeStorage.decryptString(Buffer.from(fs.readFileSync(file, 'utf8'), 'base64'));
      } catch {
        throw new Error('저장된 API 키를 읽을 수 없습니다. 설정에서 다시 넣어 주세요.');
      }
    },
    set(key) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('이 PC에서는 API 키를 안전하게 저장할 수 없습니다.');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, safeStorage.encryptString(key).toString('base64'), 'utf8');
      fs.renameSync(`${file}.tmp`, file);
    },
    clear: () => fs.rmSync(file, { force: true }),
  };
}

module.exports = { createKeyStore };
