import { radius, space, speakerCorners, useTheme } from '@/theme';
import { Icon, ListItem, Row, Sheet, type IconName } from '@/ui';

type Props = { onCamera(): void; onGallery(): void; onFile(): void; onClose(): void };

/** The "+" menu: where the attachment comes from. Picking one closes the sheet, then opens the system picker. */
export function AttachSheet({ onCamera, onGallery, onFile, onClose }: Props) {
  const t = useTheme();
  const options: { icon: IconName; title: string; detail: string; run(): void }[] = [
    { icon: 'camera', title: 'Tirar foto', detail: 'Abre a câmera', run: onCamera },
    { icon: 'gallery', title: 'Galeria', detail: 'Uma ou mais imagens', run: onGallery },
    { icon: 'file', title: 'Arquivo', detail: 'PDF, texto, CSV, JSON · até 10 MB', run: onFile },
  ];
  return (
    <Sheet title="Anexar" onClose={onClose}>
      {options.map((o) => (
        <ListItem
          key={o.icon}
          title={o.title}
          detail={o.detail}
          leading={
            <Row style={[{ padding: space.md, backgroundColor: t.accent }, speakerCorners('you', radius.control)]}>
              <Icon name={o.icon} color="onAccent" />
            </Row>
          }
          onPress={() => {
            onClose();
            o.run();
          }}
        />
      ))}
    </Sheet>
  );
}
