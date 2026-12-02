// 즐겨찾기를 더하고 지우는 동작. 담벼락 안에서도, 따로 떼어 둔 창에서도 같이 쓴다.

// 화면에 놓는 순서: 묶음 밖 즐겨찾기 먼저, 그다음 묶음마다. visible은 펼친 것만(숫자 키 1~9 순서).
export function arrangeLinks(links, groups = []) {
  const names = new Set(groups.map((g) => g.name));
  const loose = links.filter((l) => !l.group || !names.has(l.group));
  const sections = groups.map((g) => ({ name: g.name, closed: g.closed === true, links: links.filter((l) => l.group === g.name) }));
  const visible = [...loose, ...sections.filter((s) => !s.closed).flatMap((s) => s.links)];
  return { loose, sections, visible };
}

export function linkActions({ call, reload, say }) {
  async function changeLinks(name, ...args) {
    const res = await call(name, ...args);
    if (res) await reload();
    return res;
  }

  return {
    changeLinks,
    async addLink(value) {
      const res = await changeLinks('addLink', value);
      if (res) say(`즐겨찾기에 ${res.value.name}을(를) 추가했습니다.${res.value.group ? ` (${res.value.group} 묶음)` : ''}`);
      return Boolean(res);
    },
    async removeLink(id) {
      const res = await changeLinks('removeLink', id);
      if (!res) return;
      say(`즐겨찾기에서 ${res.value.name}을(를) 지웠습니다.`, {
        action: {
          label: '되돌리기',
          run: async () => { if (await changeLinks('addLink', res.value)) say('되돌렸습니다.'); },
        },
      });
    },
    // 묶음 다루기
    group: {
      async add(name) {
        const res = await changeLinks('addLinkGroup', name);
        if (res) say(`‘${res.value}’ 묶음을 만들었습니다. 즐겨찾기를 끌어다 넣거나, 편집에서 묶음을 고르세요.`);
        return Boolean(res);
      },
      async rename(oldName, name) {
        const res = await changeLinks('renameLinkGroup', oldName, name);
        if (res && res.value !== oldName) say(`묶음 이름을 ‘${res.value}’(으)로 바꿨습니다.`);
        return Boolean(res);
      },
      async remove(name) {
        const res = await changeLinks('removeLinkGroup', name);
        if (!res) return;
        const n = res.value.ids.length;
        say(`‘${name}’ 묶음을 없앴습니다.${n ? ` 안에 있던 즐겨찾기 ${n}개는 묶음 밖으로 옮겼습니다.` : ''}`, {
          action: {
            label: '되돌리기',
            run: async () => { if (await changeLinks('restoreLinkGroup', res.value)) say('되돌렸습니다.'); },
          },
        });
      },
      move: (name, by) => changeLinks('moveLinkGroup', name, by),
      toggle: (name, closed) => changeLinks('setLinkGroupClosed', name, closed),
      async set(id, group) {
        const res = await changeLinks('setLinkGroup', id, group);
        if (res) say(group ? `${res.value.name}을(를) ‘${group}’ 묶음에 넣었습니다.` : `${res.value.name}을(를) 묶음 밖으로 꺼냈습니다.`);
        return Boolean(res);
      },
      near: (id, targetId, after) => changeLinks('placeLinkNear', id, targetId, after),
    },
  };
}
