import { Badge, Popover, List, Button, Empty } from 'antd';
import { BellOutlined } from '@ant-design/icons';
import { useEffect, useState } from 'react';

interface Notification {
  id: string; text: string; time: number; read: boolean;
}

export function pushNotification(text: string) {
  const list = JSON.parse(localStorage.getItem('xian-notifications') || '[]') as Notification[];
  list.unshift({ id: Date.now().toString(), text, time: Date.now(), read: false });
  localStorage.setItem('xian-notifications', JSON.stringify(list.slice(0, 50)));
  window.dispatchEvent(new CustomEvent('xian-notification'));
}

export default function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[]>(() =>
    JSON.parse(localStorage.getItem('xian-notifications') || '[]') as Notification[]
  );
  const show = () => {
    // 打开即标记全部已读
    const list = JSON.parse(localStorage.getItem('xian-notifications') || '[]') as Notification[];
    const read = list.map((i) => ({ ...i, read: true }));
    localStorage.setItem('xian-notifications', JSON.stringify(read));
    setItems(read);
    setOpen(true);
  };
  const unread = items.filter((i) => !i.read).length;
  useEffect(() => {
    const refresh = () => setItems(JSON.parse(localStorage.getItem('xian-notifications') || '[]') as Notification[]);
    window.addEventListener('xian-notification', refresh);
    return () => window.removeEventListener('xian-notification', refresh);
  }, []);
  return (
    <Popover
      content={
        <div style={{ width: 280, maxHeight: 300, overflowY: 'auto' }}>
          {items.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='暂无消息' />
          ) : (
            <List size='small' dataSource={items} renderItem={(item) => (
              <List.Item style={{ padding: '4px 0' }}>
                <List.Item.Meta title={item.text} description={new Date(item.time).toLocaleString()} />
              </List.Item>
            )} />
          )}
        </div>
      }
      trigger='click' open={open} onOpenChange={(v) => { setOpen(v); if (v) show(); }}
    >
      <Badge count={unread} size='small'>
        <Button type='text' size='small' icon={<BellOutlined style={{ color: '#9b6bcb' }} />} />
      </Badge>
    </Popover>
  );
}
