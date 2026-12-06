import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  AppShell,
  NavLink,
  Text,
  ActionIcon,
  Group,
  Menu,
  UnstyledButton,
  Avatar,
  Divider,
  ScrollArea,
  Collapse,
  Box,
  Burger,
  Drawer,
  useMantineColorScheme,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import {
  IconInbox,
  IconCalendarEvent,
  IconCalendarWeek,
  IconCircleCheck,
  IconPlus,
  IconSettings,
  IconLogout,
  IconChevronDown,
  IconChevronRight,
  IconHash,
  IconSun,
  IconMoon,
  IconDots,
  IconEdit,
  IconTrash,
  IconTarget,
  IconClipboardList,
  IconMessageReport,
} from '@tabler/icons-react';
import { useAuthStore } from '@/stores/authStore';
import { useTaskStore, Project } from '@/stores/taskStore';
import { useFeedbackStore } from '@/stores/feedbackStore';
import { QuickAddModal } from '@/components/tasks/QuickAddModal';
import { FeedbackModal } from '@/components/feedback/FeedbackModal';
import classes from './AppLayout.module.css';

function ProjectNavItem({ project, active, taskCount, onNavigate }: {
  project: Project;
  active: boolean;
  taskCount: number;
  onNavigate: () => void;
}) {
  const { editProject, removeProject, refreshAllCounts } = useTaskStore();
  const navigate = useNavigate();

  const handleRename = () => {
    const newTitle = prompt('Новое название проекта:', project.title);
    if (newTitle && newTitle !== project.title) {
      editProject(project.id, { title: newTitle });
    }
  };

  const handleDelete = () => {
    if (confirm(`Удалить проект «${project.title}»? Задачи проекта останутся без проекта.`)) {
      removeProject(project.id).then(refreshAllCounts);
      if (active) navigate('/inbox');
    }
  };

  return (
    <Box className={classes.projectRow}>
      <NavLink
        label={project.title}
        leftSection={<IconHash size={16} color={project.color} />}
        active={active}
        onClick={onNavigate}
        variant="light"
        className={classes.projectLink}
        rightSection={<Text className={`${classes.sidebarCount} ${classes.projectCount}`} size="xs" c="dimmed">{taskCount > 0 ? taskCount : null}</Text>}
      />
      <Menu shadow="md" width={180} position="bottom-end">
        <Menu.Target>
          <ActionIcon
            size="sm"
            variant="subtle"
            className={classes.projectAction}
            aria-label={`Меню проекта «${project.title}»`}
          >
            <IconDots size={14} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item leftSection={<IconEdit size={14} />} onClick={handleRename}>
            Переименовать
          </Menu.Item>
          <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={handleDelete}>
            Удалить
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </Box>
  );
}

const NAV_ITEMS = [
  { label: 'Входящие', icon: IconInbox, path: '/inbox', countKey: 'inbox' as const },
  { label: 'Сегодня', icon: IconCalendarEvent, path: '/today', countKey: 'today' as const },
  { label: 'Предстоящие', icon: IconCalendarWeek, path: '/upcoming', countKey: null },
  { label: 'Выполнено', icon: IconCircleCheck, path: '/completed', countKey: 'completed' as const }
];

export function AppLayout({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuthStore();
  const { projects, projectTaskCounts, navCounts, fetchProjects, refreshAllCounts } = useTaskStore();
  const openFeedback = useFeedbackStore((s) => s.openModal);
  const { colorScheme, toggleColorScheme } = useMantineColorScheme();
  const isMobile = useMediaQuery('(max-width: 47.99em)');
  const [opened, setOpened] = useState(true);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [quickAdd, setQuickAdd] = useState(false);

  useEffect(() => {
    fetchProjects();
    refreshAllCounts();
  }, []);

  // Auto-close sidebar on mobile
  useEffect(() => {
    if (isMobile) setOpened(false);
  }, [isMobile]);

  // Close sidebar on navigation on mobile
  const handleNavigate = (path: string) => {
    navigate(path);
    if (isMobile) setOpened(false);
  };

  const navigation = (
    <>
            <AppShell.Section>
              <Group justify="space-between" mb="xs">
                <Menu shadow="md" width={200}>
                  <Menu.Target>
                    <UnstyledButton>
                      <Group gap="xs">
                        <Avatar size="sm" color="indigo" radius="xl">
                          {user?.name?.[0] || user?.email?.[0] || '?'}
                        </Avatar>
                        <Text size="sm" fw={500} style={{ maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {user?.name || user?.email}
                        </Text>
                      </Group>
                    </UnstyledButton>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item leftSection={<IconTarget size={14} />} onClick={() => handleNavigate('/goals')}>
                      Мои цели
                    </Menu.Item>
                    <Menu.Item leftSection={<IconClipboardList size={14} />} onClick={() => handleNavigate('/retrospectives')}>
                      Обзоры недели
                    </Menu.Item>
                    {user?.is_admin && (
                      <Menu.Item leftSection={<IconMessageReport size={14} />} onClick={() => handleNavigate('/admin/feedback')}>
                        Админ: Обратная связь
                      </Menu.Item>
                    )}
                    <Menu.Divider />
                    <Menu.Item leftSection={<IconSettings size={14} />} onClick={() => handleNavigate('/settings')}>
                      Настройки
                    </Menu.Item>
                    <Menu.Item
                      leftSection={colorScheme === 'dark' ? <IconSun size={14} /> : <IconMoon size={14} />}
                      onClick={() => toggleColorScheme()}
                    >
                      {colorScheme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
                    </Menu.Item>
                    <Menu.Divider />
                    <Menu.Item color="red" leftSection={<IconLogout size={14} />} onClick={() => { logout(); navigate('/login'); }}>
                      Выйти
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
                <ActionIcon variant="subtle" onClick={() => setQuickAdd(true)} title="Быстрое добавление задачи">
                  <IconPlus size={18} />
                </ActionIcon>
              </Group>
            </AppShell.Section>

            <AppShell.Section grow component={ScrollArea}>
              {NAV_ITEMS.map((item) => {
                const count = item.countKey ? navCounts[item.countKey] : 0;
                return (
                        <NavLink
                          key={item.path}
                          label={item.label}
                          leftSection={<item.icon size={18} />}
                          active={location.pathname === item.path}
                          onClick={() => handleNavigate(item.path)}
                          variant="light"
                          rightSection={count > 0 ? <Text className={classes.sidebarCount} size="xs" c="dimmed">{count}</Text> : undefined}
                        />
                      );
                    })}

                    <Divider my="sm" />

                    <Group justify="space-between" px="sm" mb={4}>
                      <UnstyledButton onClick={() => setProjectsOpen(!projectsOpen)}>
                        <Group gap={4}>
                          {projectsOpen ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                          <Text size="xs" fw={700} c="dimmed">
                            Мои проекты
                          </Text>
                        </Group>
                      </UnstyledButton>
                      <ActionIcon
                        variant="subtle"
                        size="xs"
                        onClick={() => {
                          const title = prompt('Название проекта:');
                          if (title) useTaskStore.getState().addProject({ title });
                        }}
                      >
                        <IconPlus size={14} />
                      </ActionIcon>
                    </Group>

                    <Collapse in={projectsOpen}>
                      {projects.map((p: Project) => (
                        <ProjectNavItem
                          key={p.id}
                          project={p}
                          active={location.pathname === `/project/${p.id}`}
                          taskCount={projectTaskCounts[p.id] || 0}
                          onNavigate={() => handleNavigate(`/project/${p.id}`)}
                        />
                      ))}
                      {projects.length === 0 && (
                        <Text size="xs" c="dimmed" px="sm">
                          Нет проектов
                        </Text>
                      )}
                    </Collapse>
                  </AppShell.Section>

                  <AppShell.Section>
                    <Divider mb="xs" />
                    <NavLink
                      label="Обратная связь"
                      leftSection={<IconMessageReport size={18} />}
                      onClick={() => { if (isMobile) setOpened(false); openFeedback(); }}
                      variant="light"
                      c="dimmed"
                    />
                  </AppShell.Section>
    </>
  );

  return (
    <>
      <AppShell
        navbar={{
          width: 280,
          breakpoint: 'sm',
          collapsed: { mobile: true, desktop: !opened },
        }}
        padding="md"
        styles={{
          main: { backgroundColor: colorScheme === 'dark' ? 'var(--mantine-color-dark-8)' : 'var(--mantine-color-gray-0)' },
        }}
      >
          {!isMobile && <AppShell.Navbar p="xs" style={{ borderRight: '1px solid var(--mantine-color-default-border)' }}>
            {navigation}
          </AppShell.Navbar>}

      <Drawer
        opened={Boolean(isMobile && opened)}
        onClose={() => setOpened(false)}
        title="Меню"
        closeButtonProps={{ 'aria-label': 'Закрыть меню', title: 'Закрыть меню' }}
        size={280}
        padding="xs"
        classNames={{ body: classes.mobileNavigation }}
      >
        {isMobile && navigation}
      </Drawer>

        <AppShell.Main className={classes.main}>
          <Box pos="relative" className={classes.workspace}>
            <Burger
              opened={opened}
              onClick={() => setOpened(!opened)}
              size="sm"
              style={{ position: 'absolute', top: 0, left: 0, zIndex: 10 }}
              title={opened ? 'Закрыть меню' : 'Открыть меню'}
              aria-label={opened ? 'Закрыть меню' : 'Открыть меню'}
              aria-expanded={opened}
            />
            <Box maw={location.pathname === '/goals' ? undefined : 960} mx="auto" className={classes.content}>{children}</Box>
          </Box>
        </AppShell.Main>
      </AppShell>

      <Text size="10px" lh={1.4} c="dimmed" className={classes.version}>
        v{__APP_VERSION__}
      </Text>

      <QuickAddModal
        opened={quickAdd}
        onClose={() => setQuickAdd(false)}
        defaultDueDate={location.pathname === '/today' ? new Date() : undefined}
        defaultProjectId={location.pathname.match(/^\/project\/(.+)$/)?.[1] || undefined}
      />

      <FeedbackModal />
    </>
  );
}
