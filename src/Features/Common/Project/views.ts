/** The names and starting text of .NET views: namespaces from the project and folders, AXAML and code-behind templates. */
import * as fs from 'fs';
import { ProjectInfo, classifyAxaml } from './projectFiles';

export function rootNamespace(p: ProjectInfo): string {
  let ns = p.name;
  try {
    const m = /<RootNamespace>\s*([^<]+?)\s*<\/RootNamespace>/i.exec(fs.readFileSync(p.csproj, 'utf8'));
    if (m) ns = m[1];
  } catch {
    /* default */
  }
  return ns.replace(/[^A-Za-z0-9_.]/g, '_').replace(/^(\d)/, '_$1');
}

/** The namespace of a view, from the x:Class of its AXAML (everything before the class name). */
export function namespaceOfView(axamlFile: string): string | undefined {
  const cls = classifyAxaml(axamlFile).xClass;
  return cls && cls.includes('.') ? cls.slice(0, cls.lastIndexOf('.')) : undefined;
}

export type ViewKind = 'Window' | 'UserControl' | 'Dialog' | 'Page' | 'TabbedPage' | 'CarouselPage' | 'DrawerPage';

/** View kinds a new file can be made as. */
export const VIEW_KINDS: ViewKind[] = ['Window', 'UserControl', 'Dialog', 'Page', 'TabbedPage', 'CarouselPage', 'DrawerPage'];

/** What a new page that hosts other pages starts with, so it shows something and can be filled in. */
const PAGE_HOST_BODY: Partial<Record<ViewKind, string>> = {
  TabbedPage: '    <ContentPage Header="Tab 1">\n        <Grid>\n        </Grid>\n    </ContentPage>\n    <ContentPage Header="Tab 2">\n        <Grid>\n        </Grid>\n    </ContentPage>\n',
  CarouselPage: '    <ContentPage Header="Page 1">\n        <Grid>\n        </Grid>\n    </ContentPage>\n    <ContentPage Header="Page 2">\n        <Grid>\n        </Grid>\n    </ContentPage>\n',
  DrawerPage: '    <DrawerPage.Drawer>\n        <StackPanel>\n        </StackPanel>\n    </DrawerPage.Drawer>\n    <ContentPage Header="Home">\n        <Grid>\n        </Grid>\n    </ContentPage>\n',
};

export function axamlTemplate(viewKind: ViewKind, ns: string, name: string): string {
  // a dialog is a Window that sizes to its content, cannot be resized and opens over its owner
  // Page is abstract in Avalonia 12, so a page is a ContentPage
  const kind = viewKind === 'Dialog' ? 'Window' : viewKind === 'Page' ? 'ContentPage' : viewKind;
  const title = kind === 'Window' ? `\n        Title="${name}"` + (viewKind === 'Dialog' ? '\n        WindowStartupLocation="CenterOwner" SizeToContent="WidthAndHeight" CanResize="False"' : '') : '';
  const size = kind === 'Window' ? 'd:DesignWidth="800" d:DesignHeight="450"' : 'd:DesignWidth="400" d:DesignHeight="300"';
  return `<${kind} xmlns="https://github.com/avaloniaui"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        xmlns:d="http://schemas.microsoft.com/expression/blend/2008"
        xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"
        mc:Ignorable="d" ${size}
        x:Class="${ns}.${name}"${title}>
${PAGE_HOST_BODY[viewKind] ?? '    <Grid>\n    </Grid>\n'}</${kind}>
`;
}

export function csTemplate(viewKind: ViewKind, ns: string, name: string): string {
  const kind = viewKind === 'Dialog' ? 'Window' : viewKind === 'Page' ? 'ContentPage' : viewKind;
  return `using Avalonia.Controls;

namespace ${ns};

public partial class ${name} : ${kind}
{
    public ${name}()
    {
        InitializeComponent();
    }
}
`;
}
