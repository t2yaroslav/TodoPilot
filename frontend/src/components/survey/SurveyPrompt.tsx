import { useState } from 'react';
import { useAuthStore } from '@/stores/authStore';
import { Modal, Stack, Text, Button, Group } from '@mantine/core';
import { IconSparkles } from '@tabler/icons-react';
import { useSurveyStore } from '@/stores/surveyStore';

export function SurveyPrompt() {
  const { shouldShow, openWizard, dismiss } = useSurveyStore();

  const [disabling, setDisabling] = useState(false);

  const handleOptOut = async () => {
    setDisabling(true);
    try {
      const { user, updateUser } = useAuthStore.getState();
      await updateUser({ settings: { ...user?.settings, weekly_review_enabled: false } });
      useSurveyStore.setState({ shouldShow: false });
    } catch {
      // The API interceptor reports the error; keep the invitation open to retry.
    } finally {
      setDisabling(false);
    }
  };

  const handleStart = () => {
    openWizard();
  };

  return (
    <Modal
      opened={shouldShow}
      onClose={() => { if (!disabling) void dismiss(); }}
      title={
        <Group gap="xs">
          <IconSparkles size={20} color="var(--mantine-color-indigo-6)" />
          <Text fw={600}>Обзор недели</Text>
        </Group>
      }
      size="md"
    >
      <Stack>
        <Text size="sm">
          Начало новой недели - отличное время для обзора!
          AI поможет проанализировать прошлую неделю и спланировать новую.
        </Text>
        <Text size="sm" c="dimmed">
          Это займёт пару минут. Вы сможете отредактировать предложения AI.
        </Text>
        <Group justify="space-between" wrap="nowrap" gap="xs" mt="sm">
          <Button variant="subtle" color="gray" size="xs" loading={disabling} onClick={handleOptOut}>
            Больше не предлагать
          </Button>
          <Button variant="subtle" color="gray" size="xs" disabled={disabling} onClick={dismiss}>
            Не сейчас
          </Button>
          <Button
            color="indigo"
            size="xs"
            leftSection={<IconSparkles size={16} />}
            disabled={disabling}
            onClick={handleStart}
          >
            Начать
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
