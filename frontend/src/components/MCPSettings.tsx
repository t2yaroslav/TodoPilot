import { useEffect, useState } from 'react';
import { useDataRefresh } from '@/lib/useDataRefresh';
import { Alert, Button, Code, Group, Paper, PasswordInput, Stack, Text, TextInput } from '@mantine/core';
import api from '@/api/client';

interface Access {
  id: string;
  name: string;
  expires_at: string;
  revoked_at: string | null;
}

export function MCPSettings() {
  const [accesses, setAccesses] = useState<Access[]>([]);
  const [name, setName] = useState('Мой AI-агент');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const endpoint = `${window.location.origin}/api/mcp`;
  useDataRefresh<Access[]>('/integrations/mcp/tokens', undefined, data => {
    setAccesses(data);
    setLoaded(true);
  });
  const load = async () => {
    const { data } = await api.get<Access[]>('/integrations/mcp/tokens');
    setAccesses(data);
    setLoaded(true);
  };
  useEffect(() => {
    void load().catch(() => setError('Не удалось загрузить доступы. Обновите страницу.'));
  }, []);

  const create = async () => {
    setBusy(true);
    setError('');
    setToken('');
    try {
      const { data } = await api.post<{ token: string; access: Access }>('/integrations/mcp/tokens', {
        name: name.trim(), expires_in_days: 90,
      });
      setToken(data.token);
      setAccesses((items) => [data.access, ...items]);
    } catch {
      setError('Не удалось создать доступ.');
    } finally { setBusy(false); }
  };
  const revoke = async (id: string) => {
    setBusy(true);
    setError('');
    try {
      await api.delete(`/integrations/mcp/tokens/${id}`);
      setToken('');
      await load();
    } catch {
      setError('Не удалось обновить список доступов. Обновите страницу перед повтором.');
    } finally { setBusy(false); }
  };

  return (
    <Paper p="md" radius="md" withBorder>
      <Stack gap="sm">
        <Text fw={600}>Подключение AI-агента (MCP)</Text>
        <Text size="sm">Доступ позволяет агенту читать, создавать и изменять ваши задачи, включая завершение.
          Создайте отдельный токен для каждого агента. Срок действия — 90 дней.</Text>
        <TextInput label="MCP endpoint" value={endpoint} readOnly />
        <Text size="sm">Выберите в клиенте Streamable HTTP и передайте токен в заголовке Authorization: Bearer.</Text>
        <Code block>{JSON.stringify({ mcpServers: { todopilot: {
          type: 'http', url: endpoint, headers: { Authorization: 'Bearer <YOUR_MCP_TOKEN>' },
        } } }, null, 2)}</Code>
        <Text size="xs" c="dimmed">Формат настроек зависит от клиента. Нужна поддержка HTTP и собственного Bearer-токена; OAuth не используется.</Text>
        {error && <Alert color="red">{error}</Alert>}
        <TextInput label="Название агента" maxLength={100} value={name} onChange={(event) => setName(event.currentTarget.value)} />
        <Button onClick={() => void create()} loading={busy} disabled={!loaded || !name.trim()}>Создать доступ</Button>
        {token && <Alert title="Сохраните токен сейчас" color="yellow">
          <Text size="sm" mb="xs">Он показывается только один раз. Не публикуйте его и не отправляйте в чаты.</Text>
          <PasswordInput label="Токен MCP" value={token} readOnly autoComplete="off" />
          <Button mt="xs" variant="subtle" onClick={() => setToken('')}>Скрыть</Button>
        </Alert>}
        {loaded && accesses.length === 0 && <Text size="sm">Активных доступов пока нет.</Text>}
        {accesses.map((access) => (
          <Group key={access.id} justify="space-between" wrap="wrap">
            <div>
              <Text size="sm">{access.name}</Text>
              <Text size="xs" c="dimmed">{access.revoked_at ? 'Отозван' :
                new Date(access.expires_at) <= new Date() ? 'Истёк' : 'Действует'} · до {new Date(access.expires_at).toLocaleDateString('ru')}</Text>
            </div>
            {!access.revoked_at && <Button color="red" variant="light" size="xs" disabled={busy}
              onClick={() => void revoke(access.id)}>Отозвать</Button>}
          </Group>
        ))}
      </Stack>
    </Paper>
  );
}
