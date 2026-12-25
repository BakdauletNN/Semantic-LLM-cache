import java.io.File;

public class Main{
    public static void main(String[] args){
        File file = new File("folder1/file.txt");
        System.out.println(file.exists());

    }
}