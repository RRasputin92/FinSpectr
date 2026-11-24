/* ============================================================================
   ФинСпектр · установщик для Windows
   ----------------------------------------------------------------------------
   Один exe без внешних зависимостей: приложение лежит внутри него zip-архивом
   (встроенный ресурс FinSpectrPayload.zip) и распаковывается при установке.

   Установка по-пользовательски, без прав администратора:
   %LOCALAPPDATA%\Programs\FinSpectr, ярлыки в меню «Пуск» и на рабочем столе,
   запись в «Программы и компоненты» со ссылкой на этот же exe (--uninstall).

   Сборка: npm run installer (scripts\build-installer.mjs → csc.exe из .NET).
   Ключи: --silent, --dir <путь>, --no-shortcuts, --uninstall.
   ========================================================================== */
using System;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;

namespace FinSpectr.Setup
{
    static class Program
    {
        internal const string AppName = "ФинСпектр";
        const string RegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\FinSpectr";
        const string PayloadName = "FinSpectrPayload.zip";
        const string IconName = "FinSpectr.ico";
        const string UninstallerName = "FinSpectrUninstall.exe";

        internal static string InstallDir;
        internal static bool Silent;
        internal static bool NoShortcuts;
        internal static bool UninstallMode;
        internal static bool OpenAfter;
        internal static bool DesktopShortcut = true;

        [STAThread]
        static int Main(string[] args)
        {
            ParseArgs(args);
            if (UninstallMode) return Uninstall();

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            if (Silent)
            {
                try { Install(true); return 0; }
                catch (Exception) { return 1; }
            }
            Application.Run(new SetupForm());
            return 0;
        }

        static void ParseArgs(string[] args)
        {
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i].ToLowerInvariant();
                if (a == "--silent") Silent = true;
                else if (a == "--uninstall") UninstallMode = true;
                else if (a == "--no-shortcuts") NoShortcuts = true;
                else if (a == "--dir" && i + 1 < args.Length) InstallDir = args[++i];
            }
            if (string.IsNullOrEmpty(InstallDir))
            {
                InstallDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    @"Programs\FinSpectr");
            }
            InstallDir = Path.GetFullPath(InstallDir);
        }

        /* ------------------------------------------------------------ установка */
        internal static void Install(bool silent)
        {
            Directory.CreateDirectory(InstallDir);
            ExtractPayload(InstallDir);
            File.Copy(Assembly.GetExecutingAssembly().Location,
                Path.Combine(InstallDir, UninstallerName), true);
            if (!NoShortcuts)
            {
                WriteShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppName + ".lnk"));
                if (DesktopShortcut)
                {
                    WriteShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Desktop), AppName + ".lnk"));
                }
            }
            WriteRegistry();
            if (!silent && OpenAfter) Launch();
        }

        /* Приложение внутри exe: zip с index.html, документацией и иконкой. */
        static void ExtractPayload(string dir)
        {
            Assembly asm = Assembly.GetExecutingAssembly();
            using (Stream stream = asm.GetManifestResourceStream(PayloadName))
            {
                if (stream == null) throw new InvalidOperationException("В установщике нет встроенных файлов.");
                using (ZipArchive zip = new ZipArchive(stream, ZipArchiveMode.Read))
                {
                    foreach (ZipArchiveEntry entry in zip.Entries)
                    {
                        string rel = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                        string dest = Path.Combine(dir, rel);
                        if (rel.EndsWith(Path.DirectorySeparatorChar.ToString()))
                        {
                            Directory.CreateDirectory(dest);
                            continue;
                        }
                        Directory.CreateDirectory(Path.GetDirectoryName(dest));
                        using (Stream input = entry.Open())
                        using (FileStream output = File.Create(dest))
                        {
                            input.CopyTo(output);
                        }
                    }
                }
            }
        }

        internal static string Browser()
        {
            string x86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string x64 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new string[]
            {
                Path.Combine(x86, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(x64, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(x86, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(x64, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(local, @"Google\Chrome\Application\chrome.exe")
            };
            foreach (string path in candidates)
            {
                if (File.Exists(path)) return path;
            }
            return null;
        }

        internal static string IndexPath()
        {
            return Path.Combine(InstallDir, "index.html");
        }

        /* Ярлык открывает приложение окном браузера без адресной строки;
           если Chromium-браузера нет — обычным браузером по умолчанию. */
        static void WriteShortcut(string linkPath)
        {
            string index = IndexPath();
            string browser = Browser();
            string target = browser != null ? browser : index;
            string arguments = browser != null ? "--app=\"" + new Uri(index).AbsoluteUri + "\"" : "";
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(shellType);
            object link = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { linkPath });
            Type linkType = link.GetType();
            linkType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { target });
            linkType.InvokeMember("Arguments", BindingFlags.SetProperty, null, link, new object[] { arguments });
            linkType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, link, new object[] { InstallDir });
            linkType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, link, new object[] { Path.Combine(InstallDir, IconName) });
            linkType.InvokeMember("Description", BindingFlags.SetProperty, null, link, new object[] { AppName + " · анализ финансового состояния" });
            linkType.InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
            Marshal.ReleaseComObject(link);
            Marshal.ReleaseComObject(shell);
        }

        static void WriteRegistry()
        {
            string uninstaller = Path.Combine(InstallDir, UninstallerName);
            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(RegKey))
            {
                key.SetValue("DisplayName", AppName + " " + SetupInfo.Version);
                key.SetValue("DisplayVersion", SetupInfo.Version);
                key.SetValue("Publisher", AppName);
                key.SetValue("DisplayIcon", Path.Combine(InstallDir, IconName));
                key.SetValue("InstallLocation", InstallDir);
                key.SetValue("UninstallString", "\"" + uninstaller + "\" --uninstall");
                key.SetValue("QuietUninstallString", "\"" + uninstaller + "\" --uninstall --silent");
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                key.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
                key.SetValue("EstimatedSize", DirSizeKb(InstallDir), RegistryValueKind.DWord);
            }
        }

        static int DirSizeKb(string dir)
        {
            long bytes = 0;
            foreach (string file in Directory.GetFiles(dir, "*", SearchOption.AllDirectories))
            {
                try { bytes += new FileInfo(file).Length; } catch (IOException) { }
            }
            return (int)Math.Max(1, bytes / 1024);
        }

        internal static void Launch()
        {
            string index = IndexPath();
            string browser = Browser();
            if (browser != null) ProcessStart(browser, "--app=\"" + new Uri(index).AbsoluteUri + "\"");
            else ProcessStart(index, "");
        }

        static void ProcessStart(string file, string arguments)
        {
            try
            {
                System.Diagnostics.Process.Start(file, arguments);
            }
            catch (Exception)
            {
                // Запуск не должен ломать установку: приложение уже на диске.
            }
        }

        /* ------------------------------------------------------------- удаление */
        static int Uninstall()
        {
            if (!Directory.Exists(InstallDir) && !File.Exists(IndexPath()))
            {
                string selfDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
                if (File.Exists(Path.Combine(selfDir, "index.html"))) InstallDir = selfDir;
            }
            if (!Silent)
            {
                string text = "Удалить «" + AppName + "» с этого компьютера?\n\n" +
                    "Данные, сохранённые в браузере, и выгруженные файлы останутся на месте.";
                if (MessageBox.Show(text, AppName, MessageBoxButtons.YesNo, MessageBoxIcon.Question,
                    MessageBoxDefaultButton.Button2) != DialogResult.Yes) return 0;
            }
            RemoveLink(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppName + ".lnk"));
            RemoveLink(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Desktop), AppName + ".lnk"));
            try { Registry.CurrentUser.DeleteSubKeyTree(RegKey, false); }
            catch (Exception) { }
            // exe не может удалить сам себя: папку снимает отложенная команда cmd.
            string command = "/c ping -n 3 127.0.0.1 >nul & rmdir /s /q \"" + InstallDir + "\"";
            System.Diagnostics.ProcessStartInfo info = new System.Diagnostics.ProcessStartInfo("cmd.exe", command);
            info.CreateNoWindow = true;
            info.UseShellExecute = false;
            info.WindowStyle = System.Diagnostics.ProcessWindowStyle.Hidden;
            try { System.Diagnostics.Process.Start(info); }
            catch (Exception) { }
            return 0;
        }

        static void RemoveLink(string path)
        {
            try { if (File.Exists(path)) File.Delete(path); }
            catch (Exception) { }
        }
    }

    /* ------------------------------------------------------------- диалог */
    class SetupForm : Form
    {
        readonly CheckBox desktop;
        readonly CheckBox open;
        readonly Button install;
        readonly Button cancel;
        readonly ProgressBar bar;
        readonly Label hint;

        public SetupForm()
        {
            Text = "Установка " + Program.AppName + " " + SetupInfo.Version;
            ClientSize = new Size(500, 300);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.White;

            Label title = new Label();
            title.Text = Program.AppName;
            title.Font = new Font("Segoe UI Semibold", 18F);
            title.ForeColor = Color.FromArgb(8, 13, 26);
            title.SetBounds(24, 18, 440, 34);
            Controls.Add(title);

            Label sub = new Label();
            sub.Text = "Рабочее место финансового аналитика · версия " + SetupInfo.Version;
            sub.ForeColor = Color.FromArgb(100, 118, 154);
            sub.SetBounds(26, 52, 440, 20);
            Controls.Add(sub);

            Label path = new Label();
            path.Text = "Приложение будет установлено в папку:\n" + Program.InstallDir;
            path.SetBounds(26, 84, 440, 42);
            Controls.Add(path);

            desktop = new CheckBox();
            desktop.Text = "Ярлык на рабочем столе";
            desktop.Checked = true;
            desktop.SetBounds(26, 136, 400, 22);
            Controls.Add(desktop);

            open = new CheckBox();
            open.Text = "Открыть " + Program.AppName + " после установки";
            open.Checked = true;
            open.SetBounds(26, 160, 400, 22);
            Controls.Add(open);

            hint = new Label();
            hint.Text = "Установка не требует прав администратора. Данные рабочего места\n" +
                "хранятся в браузере на этом компьютере и при удалении не стираются.";
            hint.ForeColor = Color.FromArgb(100, 118, 154);
            hint.SetBounds(26, 188, 440, 36);
            Controls.Add(hint);

            bar = new ProgressBar();
            bar.Style = ProgressBarStyle.Marquee;
            bar.Visible = false;
            bar.SetBounds(26, 232, 448, 8);
            Controls.Add(bar);

            install = new Button();
            install.Text = "Установить";
            install.SetBounds(286, 254, 100, 30);
            install.Click += OnInstall;
            Controls.Add(install);

            cancel = new Button();
            cancel.Text = "Отмена";
            cancel.SetBounds(394, 254, 80, 30);
            cancel.Click += delegate { Close(); };
            Controls.Add(cancel);

            AcceptButton = install;
            CancelButton = cancel;
        }

        void OnInstall(object sender, EventArgs e)
        {
            install.Enabled = false;
            cancel.Enabled = false;
            desktop.Enabled = false;
            open.Enabled = false;
            bar.Visible = true;
            Program.DesktopShortcut = desktop.Checked;
            Program.OpenAfter = open.Checked;
            Application.DoEvents();
            try
            {
                Program.Install(false);
            }
            catch (Exception ex)
            {
                bar.Visible = false;
                install.Enabled = true;
                cancel.Enabled = true;
                desktop.Enabled = true;
                open.Enabled = true;
                MessageBox.Show("Не удалось установить приложение:\n" + ex.Message,
                    Program.AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            bar.Visible = false;
            hint.Text = "Готово. Ярлык — в меню «Пуск», удаление — в «Программах и компонентах».";
            install.Text = "Закрыть";
            install.Enabled = true;
            install.Click -= OnInstall;
            install.Click += delegate { Close(); };
            cancel.Visible = false;
        }
    }
}
